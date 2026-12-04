from types import SimpleNamespace

import httpx
from django.test import override_settings

from apps.integrations.crm import CRMClient


@override_settings(
    CRM_MODE="http",
    CRM_BASE_URL="https://crm.example/api",
    CRM_API_KEY="secret-token",
    CRM_AUTH_HEADER="Authorization",
    CRM_AUTH_PREFIX="Bearer ",
    CRM_PIPELINE_ID="pipeline-1",
    CRM_STAGE_ID="stage-1",
    CRM_TIMEOUT_SECONDS=5,
    CRM_VERIFY_TLS=True,
)
def test_contact_event_creates_idempotent_crm_deal(monkeypatch):
    event = SimpleNamespace(
        id="event-1",
        aggregate_id="contact-1",
        payload={
            "name": "ТОО Ромашка",
            "company": "ТОО Ромашка",
            "phone": "+7 777 123 45 67",
            "email": "",
            "segment": "partnership",
            "comment": "Заявка на партнёрство. Город: Алматы",
        },
    )

    def fake_post(url, *, json, headers, timeout, verify):
        assert url == "https://crm.example/api/integrations/v1/deals"
        assert headers["Authorization"] == "Bearer secret-token"
        assert headers["Idempotency-Key"] == "event-1"
        assert json == {
            "title": "Партнёрство — ТОО Ромашка",
            "pipelineId": "pipeline-1",
            "stageId": "stage-1",
            "note": "Заявка на партнёрство. Город: Алматы\nСегмент: partnership",
            "contact": {
                "name": "ТОО Ромашка",
                "phone": "+7 777 123 45 67",
                "email": None,
                "company": "ТОО Ромашка",
            },
        }
        return httpx.Response(201, json={"id": "deal-1", "duplicate": False}, request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx, "post", fake_post)

    assert CRMClient().submit_contact(event) == ("deal-1", 201, "accepted")
