"""JSON in on stdin, JSON out on stdout. The product API calls the engine this way on your own computer.

Exit code 0 is success, 1 a bad request, 2 not enough data yet.
"""
import json
import sys

from .commands import answer

EXIT_CODES = {"ok": 0, "bad_request": 1, "not_enough_data": 2}


def main() -> int:
    try:
        request = json.load(sys.stdin)
    except ValueError as error:
        print(json.dumps({"error": {"code": "invalid_request", "message": str(error)}}))
        return 1
    outcome, body = answer(request)
    try:
        print(json.dumps(body, allow_nan=False))
    except ValueError as error:
        print(json.dumps({"error": {"code": "invalid_request", "message": str(error)}}))
        return 1
    return EXIT_CODES[outcome]


sys.exit(main())
