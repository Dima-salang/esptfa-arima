from rest_framework.pagination import PageNumberPagination


class StandardResultsSetPagination(PageNumberPagination):
    """Page-number pagination that honours a bounded ``page_size`` query param."""

    page_size = 60
    page_size_query_param = "page_size"
    max_page_size = 200
