from datetime import timedelta
from unittest.mock import Mock, patch
from urllib.parse import parse_qs, urlparse

import pytest
from django.core import mail
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import Address, CompanyMembership, User
from apps.content.models import BlogPost, ContactRequest, PageBlock
from apps.integrations.models import OutboxEvent
from apps.integrations.tasks import process_event

pytestmark = pytest.mark.django_db


def csrf(client):
    return {"HTTP_X_CSRFTOKEN": client.get('/api/v1/auth/csrf/').data['csrf_token']}


def test_b2b_registration_profile_password_and_rotated_csrf():
    client = APIClient(enforce_csrf_checks=True)
    response = client.post('/api/v1/auth/register/', {
        'email': 'buyer@example.com', 'password': 'correct-horse-battery-staple',
        'first_name': 'Buyer', 'company_name': 'Local shop', 'company_bin': '123',
    }, format='json', **csrf(client))
    assert response.status_code == 201, response.data
    user = User.objects.get(email='buyer@example.com')
    assert CompanyMembership.objects.get(user=user).role == 'owner'
    response = client.patch('/api/v1/auth/me/', {'phone': '+77000000000'}, format='json', **csrf(client))
    assert response.status_code == 200, response.data
    assert response.data['phone'] == '+77000000000'
    response = client.post('/api/v1/auth/password/', {'old_password': 'wrong', 'new_password': 'another-strong-password'}, format='json', **csrf(client))
    assert response.status_code == 400
    response = client.post('/api/v1/auth/password/', {'old_password': 'correct-horse-battery-staple', 'new_password': 'another-strong-password'}, format='json', **csrf(client))
    assert response.status_code == 204
    assert client.get('/api/v1/auth/me/').status_code == 200
    assert client.post('/api/v1/auth/logout/', {}, format='json', **csrf(client)).status_code == 204
    assert client.get('/api/v1/auth/me/').status_code == 403


@override_settings(
    GOOGLE_OAUTH_CLIENT_ID="google-client",
    GOOGLE_OAUTH_CLIENT_SECRET="google-secret",
    GOOGLE_OAUTH_REDIRECT_URI="https://shop.example.com/api/v1/auth/google/callback/",
)
def test_google_oauth_creates_user_and_session():
    client = APIClient()
    start = client.get('/api/v1/auth/google/?next=/cabinet')
    assert start.status_code == 302
    query = parse_qs(urlparse(start.url).query)
    assert query['client_id'] == ['google-client']
    assert query['scope'] == ['openid email profile']

    token_response = Mock()
    token_response.raise_for_status.return_value = None
    token_response.json.return_value = {'access_token': 'access-token'}
    profile_response = Mock()
    profile_response.raise_for_status.return_value = None
    profile_response.json.return_value = {
        'sub': 'google-user-1', 'email': 'buyer@example.com', 'email_verified': True,
        'given_name': 'Buyer', 'family_name': 'Test',
    }
    with patch('apps.accounts.views.httpx.post', return_value=token_response), patch(
        'apps.accounts.views.httpx.get', return_value=profile_response
    ):
        callback = client.get('/api/v1/auth/google/callback/', {'code': 'code', 'state': query['state'][0]})

    assert callback.status_code == 302
    assert callback.url == '/cabinet'
    user = User.objects.get(email='buyer@example.com')
    assert user.google_sub == 'google-user-1'
    assert not user.has_usable_password()
    assert client.get('/api/v1/auth/me/').status_code == 200


@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend', SITE_DOMAIN='shop.example.com', SITE_USE_HTTPS=True)
def test_password_recovery_uses_local_users_and_one_time_token():
    user = User.objects.create_user(email='buyer@example.com', password='correct-horse-battery-staple')
    client = APIClient(enforce_csrf_checks=True)
    assert client.post('/api/v1/auth/password/reset/', {'email': user.email}, format='json', **csrf(client)).status_code == 200
    assert len(mail.outbox) == 1
    from urllib.parse import parse_qs, urlparse
    url = next(line for line in mail.outbox[0].body.splitlines() if line.startswith('https://'))
    assert urlparse(url).netloc == 'shop.example.com'
    params = parse_qs(urlparse(url).query)
    payload = {'uid': params['uid'][0], 'token': params['token'][0], 'password': 'new-strong-secret-password'}
    assert client.post('/api/v1/auth/password/confirm/', payload, format='json', **csrf(client)).status_code == 204
    assert client.post('/api/v1/auth/password/confirm/', payload, format='json', **csrf(client)).status_code == 400
    user.refresh_from_db()
    assert user.check_password(payload['password'])


def test_addresses_are_private():
    buyer = User.objects.create_user(email='buyer@example.com', password='strong-secret')
    other = User.objects.create_user(email='other@example.com', password='strong-secret')
    address = Address.objects.create(user=other, label='Office', line='Private street')
    client = APIClient()
    client.force_authenticate(buyer)
    assert client.get('/api/v1/auth/addresses/').data['count'] == 0
    assert client.patch(f'/api/v1/auth/addresses/{address.id}/', {'line': 'Changed'}, format='json').status_code == 404
    assert client.delete(f'/api/v1/auth/addresses/{address.id}/').status_code == 404


def test_public_content_does_not_expose_drafts_or_future_posts():
    BlogPost.objects.create(slug='live', title='Live', is_active=True, published_at=timezone.now())
    BlogPost.objects.create(slug='draft', title='Draft', is_active=False, published_at=timezone.now())
    BlogPost.objects.create(slug='future', title='Future', is_active=True, published_at=timezone.now()+timedelta(days=1))
    PageBlock.objects.create(block_type='hero', props={'title': 'Hello'})
    PageBlock.objects.create(block_type='text', is_active=False)
    client = APIClient()
    assert [row['slug'] for row in client.get('/api/v1/content/posts/').data] == ['live']
    assert client.get('/api/v1/content/posts/draft/').status_code == 404
    assert len(client.get('/api/v1/content/blocks/').data) == 1


@override_settings(CRM_MODE='mock')
def test_site_contact_request_is_saved_with_outbox_and_delivered():
    client = APIClient(enforce_csrf_checks=True)
    data = {'name': 'Buyer', 'phone': '+77000000000', 'company': 'Local shop', 'email': ''}
    assert client.post('/api/v1/content/requests/', data, format='json').status_code == 403
    response = client.post('/api/v1/content/requests/', data, format='json', **csrf(client))
    assert response.status_code == 201, response.data
    contact = ContactRequest.objects.get()
    event = OutboxEvent.objects.get(aggregate_id=contact.id)
    process_event(event.id)
    event.refresh_from_db()
    assert event.status == 'delivered'


@override_settings(CRM_MODE='disabled')
def test_disabled_external_crm_keeps_contact_pending():
    client = APIClient(enforce_csrf_checks=True)
    assert client.post('/api/v1/content/requests/', {'name': 'Buyer', 'phone': '123'}, format='json', **csrf(client)).status_code == 201
    event = OutboxEvent.objects.get()
    process_event(event.id)
    event.refresh_from_db()
    assert event.status == 'pending'
    assert event.attempts == 0


@override_settings(EMAIL_BACKEND='django.core.mail.backends.locmem.EmailBackend', SITE_DOMAIN='shop.example.com')
def test_company_invites_and_team_permissions():
    from urllib.parse import parse_qs, urlparse

    from apps.accounts.models import Company
    owner = User.objects.create_user(email='owner@example.com', password='strong-password')
    company = Company.objects.create(name='Local company')
    CompanyMembership.objects.create(user=owner, company=company, role='owner')
    outsider = User.objects.create_user(email='outside@example.com', password='strong-password')
    client = APIClient()
    client.force_authenticate(outsider)
    path = f'/api/v1/auth/companies/{company.id}/team/'
    assert client.get(path).status_code == 404
    client.force_authenticate(owner)
    assert client.post(path, {'email': 'employee@example.com'}, format='json').status_code == 201
    url = mail.outbox[0].body.split()[-1]
    token = parse_qs(urlparse(url).query)['invite'][0]
    guest = APIClient(enforce_csrf_checks=True)
    payload = {'email': 'wrong@example.com', 'password': 'correct-horse-battery-staple', 'invite': token}
    assert guest.post('/api/v1/auth/register/', payload, format='json', **csrf(guest)).status_code == 400
    payload['email'] = 'employee@example.com'
    assert guest.post('/api/v1/auth/register/', payload, format='json', **csrf(guest)).status_code == 201
    employee = User.objects.get(email='employee@example.com')
    membership = CompanyMembership.objects.get(user=employee, company=company)
    assert membership.role == 'buyer'
    assert client.patch(path, {'member_id': str(membership.pk), 'can_order': False}, format='json').status_code == 204
    membership.refresh_from_db()
    assert not membership.can_order
    assert guest.get(path).status_code == 404
    assert client.delete(path, {'member_id': str(membership.pk)}, format='json').status_code == 204
    assert not CompanyMembership.objects.filter(pk=membership.pk).exists()
