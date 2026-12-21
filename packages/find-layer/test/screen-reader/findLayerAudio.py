import ctypes
import json
import os
import struct
import threading
import time
import traceback

import globalPluginHandler
import nvwave
import synthDriverHandler as synth
import versionInfo


def record(**data):
    with open(os.environ["NVDA_CAPTURE"] + ".jsonl", "a", encoding="utf8") as log:
        print(json.dumps(dict(ms=round(time.time() * 1000), **data)), file=log)


def spoken(speechSequence):
    record(speech=[part for part in speechSequence if isinstance(part, str)])


# Hosted runners can lack an audio endpoint. Pace eSpeak's PCM in real time
# and discard the unplayed tail when NVDA cancels an utterance.
class Recorder:
    def __init__(self, samplesPerSec, **kwargs):
        self.samplesPerSec = samplesPerSec
        self.cancel = threading.Event()
        self.start = time.time()
        self.file = open(os.environ["NVDA_CAPTURE"] + ".wav", "wb")
        record(rate=samplesPerSec, start=self.start, version=versionInfo.version)

    def feed(self, data, size, onDone=None):
        cancel = self.cancel
        now = time.time()
        offset = round((now - self.start) * self.samplesPerSec) * 2
        self.file.seek(max(44 + offset, self.file.tell()))
        if cancel.wait(size / (2 * self.samplesPerSec)):
            size = min(size, round((time.time() - now) * self.samplesPerSec) * 2)
        self.file.write(ctypes.string_at(data, size))
        length = self.file.tell() - 44
        rate = self.samplesPerSec
        self.file.seek(0)
        self.file.write(struct.pack(
            "<4sI8sIHHIIHH4sI", b"RIFF", length + 36, b"WAVEfmt ", 16,
            1, 1, rate, rate * 2, 2, 16, b"data", length,
        ))
        self.file.seek(0, 2)
        self.file.flush()
        if onDone and not cancel.is_set():
            onDone()

    def stop(self):
        self.cancel.set()
        self.cancel = threading.Event()

    def idle(self):
        pass

    def close(self):
        self.file.close()


class GlobalPlugin(globalPluginHandler.GlobalPlugin):
    def __init__(self):
        super().__init__()
        player = nvwave.WavePlayer
        try:
            synth.pre_synthSpeak.register(spoken)
            nvwave.WavePlayer = Recorder
            synth.setSynth("espeak")
            record(voice=synth.getSynth().name)
        except Exception:
            record(error=traceback.format_exc())
        finally:
            nvwave.WavePlayer = player

    def terminate(self):
        synth.pre_synthSpeak.unregister(spoken)
