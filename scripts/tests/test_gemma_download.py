"""Reproduce resumable Gemma downloads using tiny, local responses."""
import hashlib
import io
from unittest.mock import patch

import pytest

from scripts.prepare_gemma4 import download


@pytest.mark.parametrize("chunk_size", [2, 8])
def test_corrupt_completed_download_can_be_retried(tmp_path, chunk_size):
    dest = tmp_path / "a.gguf"
    expected = b"abcd"
    if chunk_size == 2:
        dest.with_suffix(".part0000").write_bytes(b"XX")
        dest.with_suffix(".part0001").write_bytes(b"cd")
    else:
        dest.with_suffix(".gguf.partial").write_bytes(b"XXcd")

    def fetch(request, timeout):
        byte_range = request.get_header("Range")
        if not byte_range:
            return io.BytesIO(expected)
        start, end = map(int, byte_range.removeprefix("bytes=").split("-"))
        response = io.BytesIO(expected[start:end+1])
        response.status = 206
        response.headers = {"Content-Range": f"bytes {start}-{end}/4"}
        return response

    def attempt():
        download("https://example.invalid/a", dest, 4, hashlib.sha256(expected).hexdigest(),
                 chunk_size=chunk_size, workers=1)

    with patch("urllib.request.urlopen", side_effect=fetch) as mocked:
        if chunk_size == 2:
            with pytest.raises(ValueError, match="Checksum mismatch"):
                attempt()
            assert not mocked.called
        attempt()
    assert dest.read_bytes() == expected
    assert mocked.call_count == (2 if chunk_size == 2 else 1)


def test_interrupted_download_keeps_valid_ranges(tmp_path):
    dest = tmp_path / "a.gguf"
    part = dest.with_suffix(".part0000")
    part.write_bytes(b"ab")
    with patch("time.sleep"), patch("urllib.request.urlopen", side_effect=OSError("interrupted")) as fetch:
        with pytest.raises(OSError):
            download("https://example.invalid/a", dest, 4, "unused", chunk_size=2, workers=1)
        assert all(call.args[0].get_header("Range") == "bytes=2-3" for call in fetch.call_args_list)
    assert part.read_bytes() == b"ab"
