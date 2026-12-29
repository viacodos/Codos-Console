import os
from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import Literal, Optional
from pydantic import model_validator


class Settings(BaseSettings):
    PROJECT_NAME: str = "SkyBeak AI Platform API"
    API_V1_STR: str = "/api/v1"

    # Supabase / PostgreSQL (with pgvector enabled)
    SKYBEAK_DATABASE_HOSTS: str = "*.neon.tech,*.supabase.co,*.pooler.supabase.com"
    DATABASE_URL: str = ""

    # Encryption key for storing user external DB connection strings (32 url-safe base64 bytes)
    # Generate with: python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
    DB_CREDENTIAL_ENCRYPTION_KEY: str
    MARKETPLACE_ADMIN_TOKEN: Optional[str] = None
    AUTH_JWT_SECRET: Optional[str] = None
    OPS_MARKETPLACE_CENTS: dict[str, int] = {}
    OPS_ENFORCE_TOKENS: bool = False
    OPS_WRITES: bool = False
    MARKETPLACE_GATEWAY_BASE_URL: str = "http://localhost:8000/api/v1/gateway"

    # Model Serving Mode:
    # "local_gpu" -> loads Qwen2.5-7B / Llama-3-8B + PEFT LoRA adapters directly on local CUDA GPU
    # "remote_worker" -> forwards inference to Colab/Azure GPU endpoint (MODEL_WORKER_URL)
    # "mock_dev" -> fast local CPU fallback for UI/API development without a GPU
    INFERENCE_MODE: str = "mock_dev"
    MODEL_WORKER_URL: Optional[str] = None
    HF_TOKEN: Optional[str] = None

    # Base Models & LoRA Adapter Paths (Local folders or HuggingFace repo IDs)
    QWEN_BASE_MODEL: str = "Qwen/Qwen2.5-7B-Instruct"
    LLAMA_BASE_MODEL: str = "meta-llama/Meta-Llama-3-8B-Instruct"

    ADAPTER_SME_PATH: str = "./adapters/llama_sme_v4"
    ADAPTER_RETAIL_PATH: str = "./adapters/llama_retail_ecom_mfg_v4"
    ADAPTER_HEALTHCARE_PATH: str = "./adapters/llama_healthcare_v4"

    # Embedding Model (384-dim, matching all 3 trained repos)
    EMBEDDING_MODEL_NAME: str = "sentence-transformers/all-MiniLM-L6-v2"
    SKYBEAK_SEMANTIC_SEARCH: bool = False
    EMBEDDING_DIM: int = 384

    # Local / Azure Storage for Uploaded Docs
    UPLOAD_DIR: str = "./storage/uploads"

    # CORS Origins (Next.js frontend)
    CORS_ORIGINS: list[str] = ["http://localhost:3000", "http://127.0.0.1:3000"]

    # CallColleague.ai (Vapi Voice AI + Telephony)
    CC_RECORDING_ENABLED: bool = False
    CC_ARTIFACT_RETENTION_DAYS: int = 0
    CC_POLAR_TOKEN: Optional[str] = None
    CC_POLAR_WEBHOOK_SECRET: Optional[str] = None
    MODEL_HUB_POLAR_PRODUCTS: dict[str, dict[str, str]] = {}
    CC_POLAR_PRODUCTS: dict[str, str] = {}
    CC_ENVIRONMENT: Literal["development", "staging", "production"] = "development"

    @model_validator(mode="before")
    @classmethod
    def resolve_database_url(cls, values):
        if isinstance(values, dict):
            current = str(values.get("DATABASE_URL") or "").strip()
            if not current:
                candidate = (
                    os.getenv("DATABASE_URL")
                    or os.getenv("POSTGRES_URL")
                    or os.getenv("POSTGRES_PRISMA_URL")
                    or os.getenv("POSTGRES_URL_NON_POOLING")
                    or ""
                ).strip()
                if not candidate:
                    raise ValueError(
                        "DATABASE_URL is required (or provide POSTGRES_URL / POSTGRES_PRISMA_URL / POSTGRES_URL_NON_POOLING)."
                    )
                values["DATABASE_URL"] = candidate
        return values

    @property
    def cc_live(self) -> bool:
        return self.CC_ENVIRONMENT != "development" or self.APP_PUBLIC_URL.startswith("https://")

    @model_validator(mode="after")
    def validate_voice_environment(self):
        if os.getenv("VERCEL") and self.UPLOAD_DIR == "./storage/uploads":
            self.UPLOAD_DIR = "/tmp/codos_uploads"
        origins = list(self.CORS_ORIGINS)
        frontend_origin = (self.FRONTEND_URL or "").strip().rstrip("/")
        if frontend_origin and frontend_origin not in origins:
            origins.append(frontend_origin)
        vercel_url = (os.getenv("VERCEL_URL") or "").strip().rstrip("/")
        if vercel_url:
            vercel_origin = vercel_url if vercel_url.startswith("http") else f"https://{vercel_url}"
            if vercel_origin not in origins:
                origins.append(vercel_origin)
        self.CORS_ORIGINS = origins
        if self.CC_ARTIFACT_RETENTION_DAYS < 0 or (self.CC_RECORDING_ENABLED and not self.CC_ARTIFACT_RETENTION_DAYS):
            raise ValueError("Set a positive retention period before enabling voice recordings")
        if self.cc_live and (self.ALLOW_DEV_SELF_RECHARGE or self.ALLOW_DEV_AUTO_ACTIVATE_PLAN or self.TWILIO_DRY_RUN):
            raise ValueError("Call Colleague development overrides require local development")
        if self.CC_ENVIRONMENT != "development" and not self.APP_PUBLIC_URL.startswith("https://"):
            raise ValueError("Call Colleague requires an HTTPS public URL")
        return self

    VAPI_PRIVATE_API_KEY: Optional[str] = None
    VAPI_PUBLIC_KEY: Optional[str] = None
    VAPI_WEBHOOK_SECRET: Optional[str] = None
    ALLOW_DEV_SELF_RECHARGE: bool = False
    ALLOW_DEV_AUTO_ACTIVATE_PLAN: bool = False
    APP_PUBLIC_URL: str = "http://localhost:8000"
    TWILIO_ACCOUNT_SID: Optional[str] = None
    TWILIO_AUTH_TOKEN: Optional[str] = None
    TWILIO_PHONE_NUMBER: Optional[str] = None
    TWILIO_VERIFY_SERVICE_SID: Optional[str] = None
    TWILIO_BUNDLE_SID_GB: Optional[str] = None
    TWILIO_BUNDLE_SID_AU: Optional[str] = None
    TWILIO_DRY_RUN: bool = False
    VAPI_LIVE_MAX_DURATION_SECONDS: int = 600
    VAPI_SILENCE_TIMEOUT_SECONDS: int = 30
    VAPI_SANDBOX_MAX_DURATION_SECONDS: int = 180
    SANDBOX_RATE_LIMIT_MAX_PER_DAY: int = 5
    SANDBOX_RATE_LIMIT_WINDOW_SECONDS: int = 86400

    # CallColleague.ai Google Calendar OAuth (per-tenant calendar connect)
    GOOGLE_CLIENT_ID: Optional[str] = None
    GOOGLE_CLIENT_SECRET: Optional[str] = None
    GOOGLE_OAUTH_REDIRECT_URI: str = "http://localhost:8000/api/v1/integrations/google/callback"
    FRONTEND_URL: str = "http://localhost:3000"

    # Usage & Analytics SMTP Email Alerts (backend-only)
    SMTP_HOST: Optional[str] = None
    SMTP_PORT: int = 587
    SMTP_USERNAME: Optional[str] = None
    SMTP_PASSWORD: Optional[str] = None
    SMTP_FROM_EMAIL: Optional[str] = None
    SMTP_FROM_NAME: str = "Codos Console"
    SMTP_STARTTLS: bool = True
    USAGE_EMAIL_ALERTS_ENABLED: bool = False

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
