"""Errors the worker reports to the app. Messages are shown to the user, so keep them plain."""


class WorkerError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


class Cancelled(WorkerError):
    def __init__(self) -> None:
        super().__init__("cancelled", "Processing was cancelled.")


def unsupported_image() -> WorkerError:
    return WorkerError(
        "unsupported_format",
        "This file isn't a supported photo. Use a JPG, PNG or WebP photo.",
    )


def corrupt_image() -> WorkerError:
    return WorkerError(
        "corrupt_image",
        "This photo couldn't be read. It may be damaged or only partly downloaded.",
    )


def image_too_large() -> WorkerError:
    return WorkerError(
        "image_too_large",
        "This photo is too large to process (over 80 megapixels). Use a smaller copy.",
    )


def no_subject() -> WorkerError:
    return WorkerError(
        "no_subject",
        "No pet was found in this photo. Try a photo where your pet is clearly visible and in focus.",
    )
