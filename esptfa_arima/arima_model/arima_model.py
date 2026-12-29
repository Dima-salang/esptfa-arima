from functools import lru_cache
import logging
import os
import pickle
import traceback
from typing import List

import numpy as np
import pandas as pd
from django.db import transaction

from Test_Management.models import (
    FormativeAssessmentScore,
    PredictedScore,
    Student,
)

from .arima_statistics import (
    compute_document_statistics,
    compute_student_statistics,
    compute_test_statistics,
)

MASTERY_THRESHOLD = 0.81
PASSING_THRESHOLD = 0.70
DEFAULT_POST_TEST_MAX_SCORE = 60.0

logger = logging.getLogger("arima_model")


def preprocess_data(analysis_document):
    """
    Preprocesses formative assessment scores from the database into a DataFrame suitable for ARIMA modeling.
    """
    # get the formative assessment scores from the db
    fa_scores = FormativeAssessmentScore.objects.filter(
        analysis_document=analysis_document
    ).select_related(
        "student_id",
        "student_id__section",
        "topic_mapping__topic"
    )

    if not fa_scores.exists():
        logger.warning(f"No formative assessment scores found for analysis document {analysis_document.pk}")
        raise FormativeAssessmentScore.DoesNotExist

    data = []
    for score in fa_scores:
        student = score.student_id
        topic = score.topic_mapping.topic if score.topic_mapping else None

        data.append({
            "student_id": student.lrn,
            "first_name": student.first_name,
            "last_name": student.last_name,
            "section": student.section.section_name if student.section else "N/A",
            "test_number": int(score.test_number),
            "score": score.score,
            "max_score": topic.max_score if topic and topic.max_score else 100.0,
            "date": score.date,
        })

    df = pd.DataFrame(data)

    # make test number into int
    df["test_number"] = df["test_number"].astype(int)

    # Sort per student before filling so one student's scores never leak into another.
    df = df.sort_values(["student_id", "date", "test_number"]).reset_index(drop=True)
    df["score"] = df.groupby("student_id")["score"].ffill().fillna(0)

    # normalize test scores
    df["normalized_scores"] = df["score"] / df["max_score"]

    # normalize passing threshold
    df["normalized_passing_threshold"] = 0.70

    # iterate over each student and transform into long format
    features_list = []
    for student_id, student_data in df.groupby("student_id"):
        scores = student_data["normalized_scores"]

        # calculate the weighted mean of the scores
        features_list.append({
            "student_id": student_id,
            "weighted_mean_score": weighted_mean_score(scores),
            "std_score": score_std(scores),
            "last_score": last_score(scores),
            "trend_slope": trend_slope(scores),
            "first_last_delta": first_last_delta(scores),
            "recent_trend_slope": recent_trend_slope(scores),
            "coefficient_of_variation": coefficient_of_variation(scores),
            "mastery_consistency": mastery_consistency(scores),
            "recent_decay": recent_decay(scores),
            "downside_risk": downside_risk(scores),
            "normalized_passing_threshold": 0.70, # adding this for predicted status
            "test_number": student_data["test_number"].max() # use the last test number as ref
        })

    feature_df = pd.DataFrame(features_list)

    return df, feature_df

def weighted_mean_score(scores: List[float], lam: float = 0.9) -> float:
    """
    lam: decay factor (0 < lam < 1)
    Higher lam = slower decay
    """
    scores = np.asarray(scores)
    T = len(scores)
    weights = np.array([lam ** (T - t - 1) for t in range(T)])
    return float(np.sum(weights * scores) / np.sum(weights))


def last_score(scores):
    scores = np.asarray(scores)
    return float(scores[-1])


def trend_slope(scores: List[float]) -> float:
    scores = np.asarray(scores)
    T = len(scores)

    if T < 2:
        return 0.0

    t = np.arange(1, T + 1)
    t_mean = t.mean()
    y_mean = scores.mean()

    numerator = np.sum((t - t_mean) * (scores - y_mean))
    denominator = np.sum((t - t_mean) ** 2)

    return float(numerator / denominator)


def first_last_delta(scores: List[float]) -> float:
    scores = np.asarray(scores)
    return float(scores[-1] - scores[0])

def recent_trend_slope(scores: List[float], k: int = 5) -> float:
    if len(scores) < k:
        return trend_slope(scores)
    return trend_slope(scores[-k:])


def score_std(scores: List[float]) -> float:
    scores = np.asarray(scores)
    return float(scores.std())

def coefficient_of_variation(scores: List[float], eps: float = 1e-8) -> float:
    scores = np.asarray(scores)
    mean = scores.mean()
    std = scores.std()
    return float(std / (mean + eps))

def mastery_consistency(scores, threshold=MASTERY_THRESHOLD):
    scores = np.asarray(scores)
    return float(np.mean(scores >= threshold))

def recent_decay(scores, k=3):
    if len(scores) < k:
        return 0.0
    overall_mean = scores.mean()
    recent_mean = scores.iloc[-k:].mean()
    return recent_mean - overall_mean


def downside_risk(scores, threshold=PASSING_THRESHOLD):
    scores = np.asarray(scores)
    if len(scores) == 0:
        return 0.0
    return (scores < threshold).mean()


@lru_cache(maxsize=1)
def _load_prediction_model(model_path):
    with open(model_path, "rb") as file_handle:
        return pickle.load(file_handle)


def make_predictions(features_df, analysis_document):
    """
    Make predictions for all students using the features_df (aggregated) and analysis_document
    Returns features_df with predictions and status added.
    """
    # drop the non-feature columns
    X = features_df.drop(columns=["student_id", "normalized_passing_threshold", "test_number"], errors='ignore')
    x_numpy = X.to_numpy()

    model_path = os.path.join(os.path.dirname(__file__), "model", "esptfa_xgboost.pkl")
    if not os.path.exists(model_path):
        logger.error("Model not found at path: %s", model_path)
        raise FileNotFoundError(f"Model not found at path: {model_path}")

    try:
        model = _load_prediction_model(model_path)
    except Exception:
        logger.exception("Error loading prediction model from %s", model_path)
        raise

    # make the predictions
    # predictions is a numpy array of length = number of students
    normalized_predictions = model.predict(x_numpy)

    # set post test max score
    post_test_max_score = analysis_document.post_test_max_score if analysis_document.post_test_max_score else DEFAULT_POST_TEST_MAX_SCORE

    # add the predictions to the features_df (one row per student)
    # convert to raw scores for saving to DB
    features_df["predictions"] = normalized_predictions * post_test_max_score
    # ensure that the predictions is between 0 and max score
    features_df["predictions"] = features_df["predictions"].clip(lower=0, upper=post_test_max_score)
    features_df["post_test_max_score"] = post_test_max_score

    # assign the predicted status
    features_df = assign_predicted_status(features_df)

    return features_df



def assign_predicted_status(student_data):
    """
        Assign the predicted status to the student data
    """
    # Calculate predicted percentage
    percent = (student_data["predictions"] / student_data["post_test_max_score"]) * 100

    # Categorize based on new performance levels:
    # Mastery Learners: 81%+
    # Monitoring Learners: 70.00% - 80.99%
    # Priority Support Learners: below 70%
    conditions = [
        percent >= 81,
        (percent >= 70) & (percent < 81),
        percent < 70
    ]
    choices = [
        "Mastery Learners",
        "Monitoring Learners",
        "Priority Support Learners"
    ]

    student_data["predicted_status"] = np.select(conditions, choices, default="Priority Support Learners")

    return student_data


def save_predictions(student_data, analysis_document):
    """
        Save the predictions to db with PredictedScore
    """

    # get the students by LRN (primary key)
    unique_lrns = student_data["student_id"].unique()
    students_query = Student.objects.filter(lrn__in=unique_lrns)
    student_map = {s.lrn: s for s in students_query}

    # pred scores to save arr
    pred_scores = []

    # save the predictions to db
    for _, row in student_data.iterrows():
        student = student_map.get(row["student_id"])
        if not student:
            logger.error(f"Student {row['student_id']} not found in database.")
            continue

        pred_scores.append(PredictedScore(
            student_id=student,
            score=row["predictions"],
            max_score=row["post_test_max_score"],
            passing_threshold=row["normalized_passing_threshold"],
            predicted_status=row["predicted_status"],
            analysis_document=analysis_document,
            test_number=row["test_number"],
        ))


    PredictedScore.objects.bulk_create(pred_scores)





def arima_driver(analysis_document):
    """Run prediction and statistics generation for one analysis document."""
    try:
        with transaction.atomic():
            processed_data, features_df = preprocess_data(analysis_document)
            predictions_df = make_predictions(features_df, analysis_document)
            save_predictions(predictions_df, analysis_document)

            compute_document_statistics(processed_data, analysis_document)
            compute_test_statistics(processed_data, analysis_document)
            compute_student_statistics(processed_data, analysis_document)

            analysis_document.status = True
            analysis_document.save(update_fields=["status"])

        logger.info(
            "Analysis document processed successfully: %s",
            analysis_document.analysis_document_id,
        )
        return True

    except FormativeAssessmentScore.DoesNotExist:
        logger.error(
            "No formative assessment scores found for analysis document %s",
            analysis_document.analysis_document_id,
        )
        raise
    except Exception as exc:
        logger.error(
            "Error processing analysis document %s: %s",
            analysis_document.analysis_document_id,
            exc,
        )
        logger.error(traceback.format_exc())
        raise
