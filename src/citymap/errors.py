"""Exceptions raised by the citymap package."""


class CitymapError(Exception):
    """Base class of every error the citymap package raises on purpose."""


class CityFileError(CitymapError):
    """A city file is damaged, of the wrong kind, or beyond the format's limits.

    `where` names the row group (its layer and block) when the damage is inside one.
    """

    def __init__(self, message: str, where: str | None = None) -> None:
        super().__init__(f"{where}: {message}" if where else message)
        self.where = where
