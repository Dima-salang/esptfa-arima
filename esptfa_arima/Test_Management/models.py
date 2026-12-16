from django.db import models
from django.contrib.auth.models import User
from Authentication.models import Student
import uuid
# Create your models here.


class IdempotencyKey(models.Model):
    idempotency_key = models.UUIDField(unique=True, primary_key=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    returned_draft_key = models.UUIDField(unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]


class Subject(models.Model):
    subject_id = models.AutoField(unique=True, primary_key=True)
    subject_name = models.CharField(max_length=100)

    def __str__(self):
        return self.subject_name

    class Meta:
        ordering = ["-subject_id"]


class Quarter(models.Model):
    quarter_id = models.AutoField(unique=True, primary_key=True)
    quarter_name = models.CharField(max_length=20)

    def __str__(self):
        return self.quarter_name

    class Meta:
        ordering = ["-quarter_id"]


class Section(models.Model):
    section_id = models.AutoField(unique=True, primary_key=True)
    section_name = models.CharField(max_length=100)

    # ensure that there is only one adviser per section
    adviser = models.OneToOneField(
        User, on_delete=models.SET_NULL, null=True, related_name="advising_section"
    )

    def __str__(self):
        return self.section_name

    class Meta:
        ordering = ["-section_id"]


# pairs the teacher for a specific subject and section
class TeacherAssignment(models.Model):
    teacher = models.ForeignKey(User, on_delete=models.CASCADE)
    section = models.ForeignKey(Section, on_delete=models.CASCADE)
    subject = models.ForeignKey(Subject, on_delete=models.CASCADE)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.teacher} - {self.section} - {self.subject}"

    class Meta:
        ordering = ["-created_at"]


# draft version of the analysis document
class TestDraft(models.Model):
    user_teacher = models.ForeignKey(User, on_delete=models.CASCADE)
    test_draft_id = models.UUIDField(unique=True, primary_key=True, default=uuid.uuid4)
    title = models.CharField(max_length=100)
    quarter = models.ForeignKey(Quarter, on_delete=models.CASCADE)
    subject = models.ForeignKey(Subject, on_delete=models.CASCADE)
    test_content = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    section_id = models.ForeignKey(Section, on_delete=models.CASCADE)
    status = models.CharField(max_length=10, default="draft")

    def __str__(self):
        return f"{self.title} - {self.test_draft_id}"

    class Meta:
        ordering = ["-created_at"]


class AnalysisDocument(models.Model):
    analysis_document_id = models.AutoField(unique=True, primary_key=True)
    analysis_doc_title = models.CharField(max_length=100)
    quarter = models.ForeignKey(Quarter, on_delete=models.CASCADE, null=True)
    subject = models.ForeignKey(Subject, on_delete=models.CASCADE, null=True)
    upload_date = models.DateTimeField(auto_now_add=True)
    test_start_date = models.DateField(null=True)

    # max score of the post_test
    post_test_max_score = models.FloatField(null=True)

    # ignore the analysis_doc field for now since it is not used
    analysis_doc = models.FileField(upload_to="analysis_documents/", null=True)

    teacher = models.ForeignKey(User, on_delete=models.CASCADE, null=True, blank=True)
    section = models.ForeignKey(Section, on_delete=models.CASCADE)
    status = models.BooleanField(default=False)  # True if processed, False if not

    def __str__(self):
        return self.analysis_doc_title

    class Meta:
        ordering = ["-upload_date"]


class TestTopic(models.Model):
    topic_id = models.AutoField(unique=True, primary_key=True)
    topic_name = models.CharField(max_length=100)
    subject = models.ForeignKey(Subject, on_delete=models.CASCADE, null=True)
    max_score = models.FloatField(null=True, blank=True)
    test_number = models.CharField(max_length=5, null=True, blank=True)

    def __str__(self):
        return self.topic_name

    class Meta:
        ordering = ["-topic_id"]

    @classmethod
    def get_or_create_topic(cls, topic_name):
        """Get existing topic or create a new one (handles duplicates)"""
        topic_name = topic_name.strip()
        try:
            return cls.objects.get(topic_name__iexact=topic_name)
        except cls.DoesNotExist:
            return cls.objects.create(topic_name=topic_name)


class TestTopicMapping(models.Model):
    """Maps test numbers to topics for a specific analysis document"""

    mapping_id = models.AutoField(unique=True, primary_key=True)
    analysis_document = models.ForeignKey(
        AnalysisDocument, on_delete=models.CASCADE, related_name="test_topics"
    )
    topic = models.ForeignKey(TestTopic, on_delete=models.CASCADE)

    def __str__(self):
        return f"{self.analysis_document.analysis_doc_title} - Test {self.topic.test_number}: {self.topic}"

    class Meta:
        ordering = ["-mapping_id"]


class FormativeAssessmentScore(models.Model):
    formative_assessment_score_id = models.AutoField(unique=True, primary_key=True)
    analysis_document = models.ForeignKey(
        AnalysisDocument, on_delete=models.CASCADE, null=True
    )
    student_id = models.ForeignKey(Student, on_delete=models.CASCADE)
    score = models.FloatField()
    date = models.DateField(auto_now_add=True)
    test_number = models.CharField(max_length=5)
    topic_mapping = models.ForeignKey(
        TestTopicMapping, on_delete=models.SET_NULL, null=True, blank=True
    )
    passing_threshold = models.FloatField(null=True, blank=True)

    def __str__(self):
        return f"{self.student_id} - {self.test_number}: {self.score}"

    class Meta:
        ordering = ["-date", "-formative_assessment_score_id"]


class PredictedScore(models.Model):
    predicted_score_id = models.AutoField(unique=True, primary_key=True)
    analysis_document = models.ForeignKey(
        AnalysisDocument, on_delete=models.CASCADE, null=True
    )
    student_id = models.ForeignKey(Student, on_delete=models.CASCADE)
    score = models.FloatField()
    date = models.DateField(auto_now_add=True)
    test_number = models.CharField(max_length=5)
    predicted_status = models.CharField(max_length=20, null=True, blank=True)
    passing_threshold = models.FloatField()
    max_score = models.FloatField(null=True)

    def __str__(self):
        return f"{self.student_id} - {self.test_number}: {self.score}"

    class Meta:
        ordering = ["-date", "-predicted_score_id"]


class AnalysisDocumentStatistic(models.Model):
    analysis_document_statistic_id = models.AutoField(unique=True, primary_key=True)
    analysis_document = models.ForeignKey(AnalysisDocument, on_delete=models.CASCADE)
    mean = models.FloatField()
    standard_deviation = models.FloatField()
    median = models.FloatField()
    minimum = models.FloatField()
    maximum = models.FloatField()
    mode = models.FloatField()
    total_students = models.IntegerField()
    mean_passing_threshold = models.FloatField()
    heatmap = models.FileField(upload_to="heatmaps/", null=True)

    def __str__(self):
        return f"{self.analysis_document.analysis_doc_title} Statistics"

    class Meta:
        ordering = ["-analysis_document_statistic_id"]


class AnalysisDocumentInsights(models.Model):
    analysis_document_insights_id = models.AutoField(unique=True, primary_key=True)
    analysis_document = models.ForeignKey(AnalysisDocument, on_delete=models.CASCADE)
    insights = models.JSONField(null=True)
    ai_insights = models.JSONField(null=True)

    def __str__(self):
        return f"{self.analysis_document.analysis_doc_title} Insights"

    class Meta:
        ordering = ["-analysis_document_insights_id"]


class FormativeAssessmentStatistic(models.Model):
    formative_assessment_statistic_id = models.AutoField(unique=True, primary_key=True)
    formative_assessment_number = models.CharField(max_length=5)
    analysis_document = models.ForeignKey(AnalysisDocument, on_delete=models.CASCADE)
    fa_topic = models.ForeignKey(TestTopic, on_delete=models.CASCADE, null=True)
    mean = models.FloatField()
    standard_deviation = models.FloatField()
    median = models.FloatField()
    minimum = models.FloatField()
    maximum = models.FloatField()
    mode = models.FloatField(null=True)
    passing_rate = models.FloatField()
    failing_rate = models.FloatField()
    passing_threshold = models.FloatField()
    max_score = models.FloatField(null=True)
    histogram = models.FileField(upload_to="histograms/", null=True)
    scatterplot = models.FileField(upload_to="scatterplots/", null=True)
    bar_chart = models.FileField(upload_to="bar_charts/", null=True)
    boxplot = models.FileField(upload_to="boxplots/", null=True)
    student_comparison_chart = models.FileField(
        upload_to="student_comparison_charts/", null=True
    )

    def __str__(self):
        return f"{self.analysis_document.analysis_doc_title} - FA {self.formative_assessment_number} Statistics"

    class Meta:
        ordering = ["-formative_assessment_statistic_id"]


class StudentScoresStatistic(models.Model):
    student_scores_statistic_id = models.AutoField(unique=True, primary_key=True)
    analysis_document = models.ForeignKey(AnalysisDocument, on_delete=models.CASCADE)
    student = models.ForeignKey(Student, on_delete=models.CASCADE)
    mean = models.FloatField()
    standard_deviation = models.FloatField()
    median = models.FloatField()
    minimum = models.FloatField()
    maximum = models.FloatField()
    mode = models.FloatField(null=True)
    passing_rate = models.FloatField()
    failing_rate = models.FloatField()
    sum_scores = models.FloatField(null=True)
    max_possible_score = models.FloatField(null=True)
    lineplot = models.FileField(upload_to="lineplots/", null=True)
    heatmap = models.FileField(upload_to="heatmaps/", null=True)
    performance_comparison_chart = models.FileField(
        upload_to="performance_comparisons/", null=True
    )

    def __str__(self):
        return f"{self.analysis_document.analysis_doc_title} - {self.student.lrn} Statistics"

    class Meta:
        ordering = ["-student_scores_statistic_id"]


class ActualPostTest(models.Model):
    actual_post_test_id = models.AutoField(unique=True, primary_key=True)
    analysis_document = models.ForeignKey(
        AnalysisDocument, on_delete=models.CASCADE, related_name="actual_post_tests"
    )
    student = models.ForeignKey(Student, on_delete=models.CASCADE)
    score = models.FloatField()
    max_score = models.FloatField()
    status = models.CharField(max_length=20, null=True, blank=True)

    def __str__(self):
        return f"{self.student.full_name} - Actual Summative Test: {self.score}/{self.max_score} - {self.analysis_document.analysis_doc_title}"

    # enforce unique constraint on analysis_document and student
    class Meta:
        unique_together = ("analysis_document", "student")
        ordering = ["-actual_post_test_id"]


class AnalysisGroup(models.Model):
    group_id = models.AutoField(unique=True, primary_key=True)
    group_name = models.CharField(max_length=100)
    teacher = models.ForeignKey(User, on_delete=models.CASCADE)
    analysis_documents = models.ManyToManyField(
        AnalysisDocument, related_name="analysis_groups", blank=True
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.group_name} by {self.teacher.username}"

    class Meta:
        ordering = ["-created_at"]


"""
OPTIONAL ACTIVITIES
- REMEDIAL
- OPTIONAL
"""


# optional activity tied to a specific test topic and analysis document
class OptionalActivity(models.Model):
    optional_activity_id = models.AutoField(unique=True, primary_key=True)
    analysis_document = models.ForeignKey(
        AnalysisDocument, on_delete=models.CASCADE, related_name="optional_activities"
    )
    topic = models.ForeignKey(TestTopicMapping, on_delete=models.CASCADE)

    # activity details
    activity_title = models.CharField(max_length=100)
    activity_description = models.TextField()
    activity_type = models.CharField(max_length=20, choices=[("remedial", "Remedial"), ("optional", "Optional")])

    # number of attempt
    attempt_limit = models.IntegerField(default=1)

    # metadata
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.activity_title} - {self.activity_type} for {self.analysis_document.analysis_doc_title}"

    class Meta:
        ordering = ["-created_at"]

# specific questions, answers, attempt

class OptionalActivityAttempt(models.Model):
    attempt_id = models.AutoField(unique=True, primary_key=True)
    optional_activity = models.ForeignKey(
        OptionalActivity, on_delete=models.CASCADE, related_name="activity_attempts"
    )
    student = models.ForeignKey(Student, on_delete=models.CASCADE)
    score = models.FloatField(null=True, blank=True)
    attempt_date = models.DateTimeField(auto_now_add=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.student.full_name} - Attempt for {self.optional_activity.activity_title}"
    class Meta:
        ordering = ["-attempt_date"]

class OptionalActivityQuestion(models.Model):
    question_id = models.AutoField(unique=True, primary_key=True)
    optional_activity = models.ForeignKey(
        OptionalActivity, on_delete=models.CASCADE, related_name="activity_questions"
    )
    question_type = models.CharField(max_length=20, choices=[("multiple_choice", "Multiple Choice"), ("true_false", "True/False"), ("short_answer", "Short Answer")])
    # multiple choice# multiple choice
    question_text = models.TextField()
    question_choices = models.JSONField(null=True, blank=True)  # for multiple choice questions
    correct_answer = models.TextField()
    max_score = models.FloatField(default=1.0)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Question for {self.optional_activity.activity_title}: {self.question_text[:50]}..."
    class Meta:
        ordering = ["-question_id"]


class OptionalActivityGenerationJob(models.Model):
    class Status(models.TextChoices):
        QUEUED = "queued", "Queued"
        RUNNING = "running", "Running"
        COMPLETED = "completed", "Completed"
        FAILED = "failed", "Failed"

    job_id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    requested_by = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="optional_activity_generation_jobs",
    )
    analysis_document = models.ForeignKey(
        AnalysisDocument,
        on_delete=models.CASCADE,
        related_name="optional_activity_generation_jobs",
    )
    request_data = models.JSONField()
    celery_task_id = models.CharField(max_length=255, null=True, blank=True)
    status = models.CharField(
        max_length=12, choices=Status.choices, default=Status.QUEUED, db_index=True
    )
    result_activity_ids = models.JSONField(default=list)
    error_message = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]


class OptionalActivityAnswer(models.Model):
    answer_id = models.AutoField(unique=True, primary_key=True)
    optional_activity_question = models.ForeignKey(
        OptionalActivityQuestion, on_delete=models.CASCADE, related_name="question_answers"
    )
    optional_activity_attempt = models.ForeignKey(
        OptionalActivityAttempt, on_delete=models.CASCADE, related_name="attempt_answers")
    student = models.ForeignKey(
        Student, on_delete=models.CASCADE, related_name="student_answers"
    )
    answer_text = models.TextField(null=True, blank=True)  # for short answer questions
    answer_choice = models.TextField(null=True, blank=True)  # for multiple choice questions
    score_awarded = models.FloatField(null=True, blank=True)
    is_correct = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Answer by {self.student.full_name} for Question: {self.optional_activity_question.question_text[:50]}..."
    class Meta:
        ordering = ["-answer_id", "-updated_at"]


