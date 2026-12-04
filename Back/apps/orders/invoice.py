from io import BytesIO
from html import escape
from pathlib import Path

from django.conf import settings
from django.core.files.base import ContentFile
from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

FONT_NAME = "Onest"


def _register_font():
    if FONT_NAME not in pdfmetrics.getRegisteredFontNames():
        pdfmetrics.registerFont(TTFont(FONT_NAME, Path(settings.BASE_DIR) / "assets/fonts/Onest.ttf"))


def _number(value, suffix=""):
    if value is None:
        return "По запросу"
    rendered = f"{value:,.2f}".replace(",", " ").replace(".00", "")
    return f"{rendered}{suffix}"


def build_invoice_pdf(order) -> bytes:
    _register_font()
    output = BytesIO()
    document = SimpleDocTemplate(
        output,
        pagesize=A4,
        rightMargin=14 * mm,
        leftMargin=14 * mm,
        topMargin=14 * mm,
        bottomMargin=14 * mm,
        title=f"Накладная {order.number}",
        author="NSTORE",
    )
    styles = getSampleStyleSheet()
    normal = ParagraphStyle("InvoiceNormal", parent=styles["Normal"], fontName=FONT_NAME, fontSize=9, leading=12)
    title = ParagraphStyle("InvoiceTitle", parent=normal, fontSize=17, leading=21, spaceAfter=8)
    right = ParagraphStyle("InvoiceRight", parent=normal, alignment=TA_RIGHT)
    story = [
        Paragraph(f"Накладная № {order.number}", title),
        Paragraph(f"Дата: {order.created_at:%d.%m.%Y %H:%M}", normal),
        Paragraph(f"Получатель: {escape(order.contact_name)}", normal),
        Paragraph(f"Телефон: {escape(order.contact_phone)}", normal),
    ]
    if order.company_id:
        story.append(Paragraph(f"Организация: {escape(order.company.name)}", normal))
    if order.delivery_address:
        story.append(Paragraph(f"Адрес доставки: {escape(order.delivery_address)}", normal))
    story.append(Spacer(1, 7 * mm))

    rows = [["№", "Артикул", "Товар", "Кол-во", "Ед.", "Цена", "Сумма"]]
    for index, line in enumerate(order.lines.all(), start=1):
        rows.append([
            str(index),
            line.sku or "—",
            Paragraph(escape(line.title), normal),
            _number(line.quantity),
            line.unit,
            _number(line.unit_price),
            _number(line.line_total),
        ])
    table = Table(rows, repeatRows=1, colWidths=[8 * mm, 24 * mm, 65 * mm, 18 * mm, 13 * mm, 24 * mm, 26 * mm])
    table.setStyle(TableStyle([
        ("FONTNAME", (0, 0), (-1, -1), FONT_NAME),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#E8EEF7")),
        ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#13213A")),
        ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#CBD3DF")),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("ALIGN", (0, 1), (1, -1), "CENTER"),
        ("ALIGN", (3, 1), (-1, -1), "RIGHT"),
        ("TOPPADDING", (0, 0), (-1, -1), 5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]))
    story.extend([table, Spacer(1, 6 * mm), Paragraph(f"Итого: {_number(order.total, ' ₸')}", right)])
    if order.comment:
        story.extend([Spacer(1, 3 * mm), Paragraph(f"Комментарий: {escape(order.comment)}", normal)])
    document.build(story)
    return output.getvalue()


def ensure_invoice(order):
    if order.invoice_pdf:
        return order.invoice_pdf
    order.invoice_pdf.save(f"invoice-{order.number}.pdf", ContentFile(build_invoice_pdf(order)), save=False)
    order.save(update_fields=["invoice_pdf", "updated_at"])
    return order.invoice_pdf
