from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [
        ("Test_Management", "0018_optionalactivitygenerationjob"),
    ]

    operations = [
        migrations.DeleteModel(
            name="OptionalActivityGenerationJob",
        ),
    ]
