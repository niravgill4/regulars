class InvalidRequest(ValueError):
    """The input does not have the shape the engine needs."""


class InvalidChange(InvalidRequest):
    """A what-if change that does not fit the schedule. index is its place in the list."""

    def __init__(self, index: int, message: str):
        super().__init__(message)
        self.index = index


class NotEnoughData(RuntimeError):
    """Forecasts are refused until the data thresholds are met (build prompt 6.3)."""

    def __init__(self, missing: dict):
        super().__init__(f"Still learning. {missing.get('stops', 0)} more stops and "
                         f"{missing.get('weeks', 0)} more weeks are needed.")
        self.missing = missing
