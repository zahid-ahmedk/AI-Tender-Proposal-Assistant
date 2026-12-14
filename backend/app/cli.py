"""Administration from the command line. There is no public sign-up, so the first administrator is created here:

    python -m app.cli create-admin --email you@company.com --name "Your Name"
    python -m app.cli reset-password --email you@company.com
"""
import argparse
import getpass
import sys

from sqlalchemy import select

from app.core.config import get_settings
from app.core.security import hash_password, password_problem
from app.db.session import SessionLocal
from app.models import Organization, User


def _ask_password(email: str) -> str:
    while True:
        first = getpass.getpass("Password (at least 10 characters): ")
        problem = password_problem(first, email)
        if problem:
            print(f"Password {problem}.")
            continue
        if first != getpass.getpass("Repeat password: "):
            print("The two passwords do not match.")
            continue
        return first


def create_admin(email: str, name: str, password: str | None = None) -> str:
    email = email.strip().lower()
    with SessionLocal() as db:
        if db.scalar(select(User.id).where(User.email == email)):
            return f"A user with {email} already exists. Use reset-password to change the password."
        org_id = get_settings().default_org_id
        if db.get(Organization, org_id) is None:
            db.add(Organization(id=org_id, name="My Organization", slug=f"org-{org_id.hex[:8]}"))
            db.flush()
        password = password or _ask_password(email)
        db.add(User(organization_id=org_id, email=email, full_name=name.strip(), role="admin",
                    password_hash=hash_password(password), is_active=True))
        db.commit()
    return f"Administrator {email} created. You can sign in now."


def reset_password(email: str, password: str | None = None) -> str:
    email = email.strip().lower()
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.email == email))
        if user is None:
            return f"No user with {email}."
        user.password_hash = hash_password(password or _ask_password(email))
        user.is_active = True
        db.commit()
    return f"Password for {email} changed."


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli")
    sub = parser.add_subparsers(dest="command", required=True)
    a = sub.add_parser("create-admin")
    a.add_argument("--email", required=True)
    a.add_argument("--name", required=True)
    r = sub.add_parser("reset-password")
    r.add_argument("--email", required=True)
    args = parser.parse_args(argv)
    print(create_admin(args.email, args.name) if args.command == "create-admin" else reset_password(args.email))
    return 0


if __name__ == "__main__":
    sys.exit(main())
