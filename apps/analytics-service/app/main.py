from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.api.routes import router
from app.core.config import settings

app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    docs_url=f"{settings.analytics_api_prefix}/docs",
    openapi_url=f"{settings.analytics_api_prefix}/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET"],
    allow_headers=["*"],
)

app.include_router(router, prefix=settings.analytics_api_prefix)


@app.get("/health")
def root_health():
    return {"status": "ok", "service": "propertysphere-analytics"}
