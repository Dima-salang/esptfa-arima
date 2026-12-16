
# Custom exceptions for the AI module



# wrong output shape generation error
class OutputShapeValidationError(Exception):
    """Raised when the AI model's output does not match the expected shape."""
    pass