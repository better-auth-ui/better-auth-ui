"""Internal pipe protocol. Never launch with stdout connected to a terminal."""
import asyncio
from email import policy
from email.message import EmailMessage
from email.parser import BytesParser
import json
import logging
import re
import smtplib
import sys

from aiosmtpd.smtp import SMTP

HOST = "127.0.0.1"
SENDER = "fixture@example.test"


class Sink:
    def __init__(self, recipient):
        self.recipient = recipient
        self.full = False

    async def handle_RCPT(self, server, session, envelope, address, rcpt_options):
        if address != self.recipient or envelope.rcpt_tos:
            return "550 Unknown fixture recipient"
        envelope.rcpt_tos.append(address)
        return "250 OK"

    async def handle_DATA(self, server, session, envelope):
        message = BytesParser(policy=policy.default).parsebytes(envelope.original_content)
        if (self.full or envelope.rcpt_tos != [self.recipient]
                or message.get_all("To") != [self.recipient]
                or message.get_content_type() != "text/plain"):
            return "554 Rejected fixture message"
        # Private parent pipe: not an HTTP mailbox, file or application log.
        print(json.dumps({"email": self.recipient, "url": message.get_content().strip()}), flush=True)
        self.full = True
        return "250 OK"


async def listen(recipient):
    loop = asyncio.get_running_loop()
    sink = Sink(recipient)
    server = await loop.create_server(
        lambda: SMTP(sink, hostname="localhost", auth_exclude_mechanism=["LOGIN", "PLAIN"],
                     data_size_limit=16384, timeout=10), HOST, 0)
    async with server:
        print(server.sockets[0].getsockname()[1], flush=True)
        done = asyncio.Event()
        loop.add_reader(sys.stdin.fileno(), done.set)  # EOF if the parent exits.
        try:
            await asyncio.wait_for(done.wait(), 300)
        finally:
            loop.remove_reader(sys.stdin.fileno())


def submit(port, recipient):
    if not 1024 <= port <= 65535:
        raise ValueError()
    message = EmailMessage()
    message["From"] = SENDER
    message["To"] = recipient
    message["Subject"] = "Local fixture sign-in"
    message.set_content(json.load(sys.stdin)["url"], cte="quoted-printable")
    with smtplib.SMTP(HOST, port, local_hostname="localhost", timeout=5) as client:
        client.send_message(message)


if __name__ == "__main__":
    logging.disable(logging.CRITICAL)
    try:
        mode, recipient = sys.argv[1:3]
        if recipient != "magic-link@example.test" and not re.fullmatch(r"magic-[a-f0-9-]{36}@example\.test", recipient):
            raise ValueError()
        if mode == "listen" and not sys.stdout.isatty():
            asyncio.run(listen(recipient))
        elif mode == "submit":
            submit(int(sys.argv[3]), recipient)
        else:
            raise ValueError()
    except Exception:
        sys.exit(1)  # Never expose an SMTP transcript, address or token on failure.
