# Generated manually for the optional activity models.

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("Authentication", "0008_alter_student_lrn"),
        ("Test_Management", "0016_analysisgroup"),
    ]

    operations = [
        migrations.CreateModel(
            name="OptionalActivity",
            fields=[
                ("optional_activity_id", models.AutoField(primary_key=True, serialize=False, unique=True)),
                ("activity_title", models.CharField(max_length=100)),
                ("activity_description", models.TextField()),
                ("activity_type", models.CharField(choices=[("remedial", "Remedial"), ("optional", "Optional")], max_length=20)),
                ("attempt_limit", models.IntegerField(default=1)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("analysis_document", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="optional_activities", to="Test_Management.analysisdocument")),
                ("topic", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to="Test_Management.testtopicmapping")),
            ],
            options={"ordering": ["-created_at"]},
        ),
        migrations.CreateModel(
            name="OptionalActivityAttempt",
            fields=[
                ("attempt_id", models.AutoField(primary_key=True, serialize=False, unique=True)),
                ("score", models.FloatField(blank=True, null=True)),
                ("attempt_date", models.DateTimeField(auto_now_add=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("optional_activity", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="activity_attempts", to="Test_Management.optionalactivity")),
                ("student", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to="Authentication.student")),
            ],
            options={"ordering": ["-attempt_date"]},
        ),
        migrations.CreateModel(
            name="OptionalActivityQuestion",
            fields=[
                ("question_id", models.AutoField(primary_key=True, serialize=False, unique=True)),
                ("question_type", models.CharField(choices=[("multiple_choice", "Multiple Choice"), ("true_false", "True/False"), ("short_answer", "Short Answer")], max_length=20)),
                ("question_text", models.TextField()),
                ("question_choices", models.JSONField(blank=True, null=True)),
                ("correct_answer", models.TextField()),
                ("max_score", models.FloatField(default=1.0)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("optional_activity", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="activity_questions", to="Test_Management.optionalactivity")),
            ],
            options={"ordering": ["-question_id"]},
        ),
        migrations.CreateModel(
            name="OptionalActivityAnswer",
            fields=[
                ("answer_id", models.AutoField(primary_key=True, serialize=False, unique=True)),
                ("answer_text", models.TextField(blank=True, null=True)),
                ("answer_choice", models.TextField(blank=True, null=True)),
                ("score_awarded", models.FloatField(blank=True, null=True)),
                ("is_correct", models.BooleanField(default=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("optional_activity_attempt", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="attempt_answers", to="Test_Management.optionalactivityattempt")),
                ("optional_activity_question", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="question_answers", to="Test_Management.optionalactivityquestion")),
                ("student", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="student_answers", to="Authentication.student")),
            ],
            options={"ordering": ["-answer_id", "-updated_at"]},
        ),
    ]
