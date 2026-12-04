from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("orders", "0001_initial")]

    operations = [
        migrations.AddField(
            model_name="order",
            name="invoice_pdf",
            field=models.FileField(blank=True, upload_to="order-invoices/%Y/%m/"),
        ),
    ]
