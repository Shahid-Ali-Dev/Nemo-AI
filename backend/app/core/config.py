# backend/app/core/config.py
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_FILE = Path(__file__).resolve().parents[2] / ".env"


class Settings(BaseSettings):
    DATABASE_URL: str
    JWT_SECRET: str
    JWT_EXPIRE_DAYS: int = 30
    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = "openai/gpt-oss-120b"
    GROQ_FALLBACK_MODELS: str = "llama-3.3-70b-versatile,llama-3.1-8b-instant"
    GEMINI_API_KEY: str = ""
    GEMINI_MODELS: str = (
        "gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-3.8-flash,"
        "gemini-3.6-flash,gemini-3-flash-preview,gemini-2.5-flash-lite"
    )
    PLAID_CLIENT_ID: str = ""
    PLAID_SECRET: str = ""
    CLOUDINARY_CLOUD_NAME: str = ""
    CLOUDINARY_API_KEY: str = ""
    CLOUDINARY_API_SECRET: str = ""
    CLOUDINARY_URL: str = ""
    GOOGLE_CLIENT_IDS: str = ""  # Comma-separated Web/Android/iOS OAuth client IDs

    model_config = SettingsConfigDict(
        env_file=str(ENV_FILE),
        env_file_encoding="utf-8-sig",
        extra="ignore",
    )


settings = Settings()