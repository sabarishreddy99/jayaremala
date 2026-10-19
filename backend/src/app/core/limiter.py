from fastapi import Request
from slowapi import Limiter


def client_ip(request: Request) -> str:
    """The visitor's IP, as our nginx saw it.

    nginx sets X-Real-IP to `$remote_addr`, overwriting anything the client
    sent, so it is the one header a visitor cannot forge. X-Forwarded-For is
    *appended* to (`$proxy_add_x_forwarded_for`): its first entry is whatever
    the client claimed, so keying a rate limit on it let one forged header
    reset every limit. Only its last entry, the hop nginx added, is trusted.
    The container port is bound to 127.0.0.1, so requests reach the app only
    through nginx.
    """
    real = request.headers.get("x-real-ip", "").strip()
    if real:
        return real
    xff = [p.strip() for p in request.headers.get("x-forwarded-for", "").split(",") if p.strip()]
    if xff:
        return xff[-1]
    return request.client.host if request.client else "unknown"


limiter = Limiter(key_func=client_ip)
