from urllib.parse import parse_qs, urlencode, urlparse, urlunparse
from pydantic import ConfigDict
from pydantic_settings import BaseSettings


def _normalize_sqlalchemy_url(raw_url: str) -> str:
    parsed = urlparse(raw_url)
    if not parsed.query:
        return raw_url
    qs = parse_qs(parsed.query)
    # Prisma uses ?schema=public, which psycopg2 rejects as an invalid DSN parameter
    qs.pop("schema", None)
    clean_query = urlencode(qs, doseq=True)
    return urlunparse(parsed._replace(query=clean_query))


class Settings(BaseSettings):
    app_name: str = "PropertySphere Analytics & Geospatial Service"
    analytics_api_prefix: str = "/analytics/v1"
    database_url: str = "postgresql://propertysphere:propertysphere_dev_password@localhost:5432/propertysphere"
    analytics_internal_token: str = "propertysphere-internal-token-2026"
    default_market_cap_rate: float = 0.055  # 5.5% baseline residential cap rate
    default_expense_ratio: float = 0.30     # 30% operating expense assumption if actuals missing

    @property
    def sqlalchemy_database_url(self) -> str:
        return _normalize_sqlalchemy_url(self.database_url)

    model_config = ConfigDict(env_file=".env", extra="ignore")


settings = Settings()
