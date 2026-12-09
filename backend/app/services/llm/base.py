from typing import Protocol


class LLMError(Exception):
    """Raised by providers. `retryable` errors are retried a couple of times; others stop the analysis."""

    def __init__(self, code: str, message: str, retryable: bool = False):
        super().__init__(message)
        self.code, self.message, self.retryable = code, message, retryable


class LLMClient(Protocol):
    name: str
    model: str
    external: bool  # True = tender text leaves this machine; requires the organisation switch

    def complete_json(self, *, system: str, user: str) -> str: ...
