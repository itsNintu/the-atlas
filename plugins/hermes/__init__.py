"""Hermes plugin entry point. No global state or per-call inference."""
import os
from .adapter import Adapter


def register(ctx):
    if os.environ.get("ATLAS_CAPTURE_HOST") not in (None, "", "hermes"):
        return
    from hermes_constants import get_hermes_home
    adapter = Adapter(get_hermes_home())
    ctx.on_unload(adapter.close)
    for hook, method in (
        ("pre_gateway_dispatch", adapter.dispatch), ("post_gateway_admission", adapter.admitted),
        ("pre_llm_call", adapter.before), ("on_interim_message", adapter.interim),
        ("pre_api_request", adapter.verify_request),
        ("post_llm_call", adapter.after), ("on_session_end", adapter.finish),
        ("gateway_platform_event", adapter.change), ("on_session_delete", adapter.erase),
    ):
        ctx.register_hook(hook, adapter.guard(method))
    ctx.register_middleware("llm_request", adapter.guard(adapter.request))
    adapter.start()
