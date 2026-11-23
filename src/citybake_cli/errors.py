"""Exceptions raised by the command-line package."""


class CliError(Exception):
    """An error of the command line itself: a missing file, a refused area, a failed fetch.

    The command prints it as one line and exits with code 1, like the libraries' errors.
    """
