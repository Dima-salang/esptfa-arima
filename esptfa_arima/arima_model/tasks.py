import logging

from Test_Management.models import AnalysisDocument
from arima_model.arima_model import arima_driver

logger = logging.getLogger(__name__)


def process_analysis_document(document_id):
    """Run analysis for an uploaded document and mark its final status."""
    document = AnalysisDocument.objects.get(analysis_document_id=document_id)
    try:
        success = arima_driver(document)
    except Exception:
        logger.exception("ARIMA processing failed for document %s", document_id)
        document.status = False
        document.save(update_fields=["status"])
        raise

    if not success:
        document.status = False
        document.save(update_fields=["status"])
    return bool(success)
