from pathlib import Path

from dotenv import load_dotenv

BACKEND_ENV = Path(__file__).with_name(".env")
ROOT_ENV = Path(__file__).resolve().parent.parent / ".env"
ENV_FILE = BACKEND_ENV if BACKEND_ENV.is_file() else ROOT_ENV


def load_environment() -> None:
    load_dotenv(ENV_FILE)
