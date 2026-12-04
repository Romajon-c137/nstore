import base64

import httpx
from django.conf import settings


class CRMNotConfigured(RuntimeError):
    pass


def order_payload(order) -> dict:
    return {
        "external_id": str(order.id),
        "number": order.number,
        "created_at": order.created_at.isoformat(),
        "buyer": {"id": str(order.buyer_id) if order.buyer_id else None, "company_id": str(order.company_id) if order.company_id else None, "name": order.contact_name, "phone": order.contact_phone, "email": order.contact_email},
        "delivery": {"method": order.delivery_method, "address": order.delivery_address, "comment": order.comment},
        "pricing": {"state": order.pricing_state, "currency": order.currency, "subtotal": str(order.subtotal) if order.subtotal is not None else None, "total": str(order.total) if order.total is not None else None},
        "lines": [{
            "source_ref": line.source_ref, "sku": line.sku, "title": line.title, "unit": line.unit,
            "quantity": str(line.quantity), "unit_price": str(line.unit_price) if line.unit_price is not None else None,
            "line_total": str(line.line_total) if line.line_total is not None else None,
            "availability": line.availability,
            "available_quantity": str(line.available_quantity) if line.available_quantity is not None else None,
            "availability_checked_at": line.availability_checked_at.isoformat() if line.availability_checked_at else None,
        } for line in order.lines.all()],
    }


class CRMClient:
    def submit_order(self, order) -> tuple[str, int, str]:
        if settings.CRM_MODE == "mock":
            return f"mock-{order.id}", 200, "mock accepted"
        if settings.CRM_MODE != "http" or not settings.CRM_BASE_URL or not settings.CRM_API_KEY or not settings.CRM_PIPELINE_ID or not settings.CRM_STAGE_ID:
            raise CRMNotConfigured("Настройте CRM_MODE, CRM_BASE_URL, CRM_API_KEY, CRM_PIPELINE_ID и CRM_STAGE_ID")
        from apps.orders.invoice import ensure_invoice
        invoice = ensure_invoice(order)
        with invoice.open("rb") as invoice_file:
            invoice_base64 = base64.b64encode(invoice_file.read()).decode("ascii")
        company_name = order.company.name if order.company_id else None
        lines = list(order.lines.all())
        note_lines = [
            f"Заказ: {order.number}",
            f"Позиций: {len(lines)}",
            f"Доставка: {order.delivery_address or order.delivery_method}",
        ]
        if order.comment:
            note_lines.append(f"Комментарий: {order.comment}")
        response = httpx.post(
            settings.CRM_BASE_URL.rstrip("/") + "/integrations/v1/deals",
            json={
                "title": f"Заказ {order.number}"[:200],
                "value": float(order.total or 0),
                "pipelineId": settings.CRM_PIPELINE_ID,
                "stageId": settings.CRM_STAGE_ID,
                "note": "\n".join(note_lines),
                "contact": {
                    "name": order.contact_name,
                    "phone": order.contact_phone or None,
                    "email": order.contact_email or None,
                    "company": company_name,
                },
                "document": {
                    "fileName": f"invoice-{order.number}.pdf",
                    "mimeType": "application/pdf",
                    "contentBase64": invoice_base64,
                },
            },
            headers={settings.CRM_AUTH_HEADER: f"{settings.CRM_AUTH_PREFIX}{settings.CRM_API_KEY}", "Idempotency-Key": str(order.id), "Accept": "application/json"},
            timeout=httpx.Timeout(settings.CRM_TIMEOUT_SECONDS), verify=settings.CRM_VERIFY_TLS,
        )
        response.raise_for_status()
        body = response.json()
        external_id = str(body.get("id") or "")
        if not external_id:
            raise ValueError("CRM не вернула id заказа")
        return external_id, response.status_code, "accepted"

    def submit_contact(self, event) -> tuple[str, int, str]:
        if settings.CRM_MODE == "mock":
            return f"mock-{event.aggregate_id}", 200, "mock accepted"
        if settings.CRM_MODE != "http" or not settings.CRM_BASE_URL or not settings.CRM_API_KEY or not settings.CRM_PIPELINE_ID or not settings.CRM_STAGE_ID:
            raise CRMNotConfigured("Настройте CRM_MODE, CRM_BASE_URL, CRM_API_KEY, CRM_PIPELINE_ID и CRM_STAGE_ID")
        company = event.payload.get("company") or event.payload.get("name") or "Заявка с сайта"
        note_parts = [event.payload.get("comment"), f"Сегмент: {event.payload.get('segment')}" if event.payload.get("segment") else None]
        response = httpx.post(
            settings.CRM_BASE_URL.rstrip("/") + "/integrations/v1/deals",
            json={
                "title": f"Партнёрство — {company}"[:200],
                "pipelineId": settings.CRM_PIPELINE_ID,
                "stageId": settings.CRM_STAGE_ID,
                "note": "\n".join(part for part in note_parts if part) or None,
                "contact": {
                    "name": event.payload.get("name") or company,
                    "phone": event.payload.get("phone") or None,
                    "email": event.payload.get("email") or None,
                    "company": company,
                },
            },
            headers={settings.CRM_AUTH_HEADER: f"{settings.CRM_AUTH_PREFIX}{settings.CRM_API_KEY}", "Idempotency-Key": str(event.id), "Accept": "application/json"},
            timeout=httpx.Timeout(settings.CRM_TIMEOUT_SECONDS), verify=settings.CRM_VERIFY_TLS,
        )
        response.raise_for_status()
        body = response.json()
        external_id = str(body.get("id") or "")
        if not external_id:
            raise ValueError("CRM не вернула id сделки")
        return external_id, response.status_code, "duplicate" if body.get("duplicate") else "accepted"
