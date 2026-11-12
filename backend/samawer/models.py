from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import declarative_base

Base = declarative_base()


class Account(Base):
    __tablename__ = "accounts"
    id = Column(String, primary_key=True)
    phone = Column(String, unique=True, nullable=False)
    auth_salt = Column(String, nullable=False)
    auth_hash = Column(String, nullable=False)
    kdf_salt = Column(String, nullable=False)
    wrapped_dek = Column(String, nullable=False)
    record_key = Column(String)
    recovery_wrapped_dek = Column(String)
    recovery_hash = Column(String)
    session_version = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime, nullable=False)


class Record(Base):
    __tablename__ = "records"
    id = Column(String, primary_key=True)
    account_id = Column(String, ForeignKey("accounts.id"), nullable=False)
    type = Column(String, nullable=False)
    ciphertext = Column(Text, nullable=False)
    iv = Column(String, nullable=False)
    version = Column(Integer, default=1, nullable=False)
    created_at = Column(DateTime, nullable=False)
    updated_at = Column(DateTime, nullable=False)


class RateLimit(Base):
    __tablename__ = "rate_limits"
    bucket = Column(String, primary_key=True)
    count = Column(Integer, nullable=False)
    reset_at = Column(Integer, nullable=False)


class Share(Base):
    __tablename__ = "shares"
    id = Column(String, primary_key=True)
    account_id = Column(String, ForeignKey("accounts.id"), nullable=False)
    token_hash = Column(String, unique=True, nullable=False)
    label = Column(String, nullable=False)
    ciphertext = Column(Text, nullable=False)
    iv = Column(String, nullable=False)
    expires_at = Column(DateTime, nullable=False)
    revoked = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime, nullable=False)


class Audit(Base):
    __tablename__ = "audit"
    id = Column(Integer, primary_key=True, autoincrement=True)
    # Nullable so the final "account_deleted" entry can outlive the account
    # it described without holding a foreign key to purged rows (NFR-06).
    share_id = Column(String, ForeignKey("shares.id"), nullable=True)
    account_id = Column(String, ForeignKey("accounts.id"), nullable=True)
    event = Column(String, nullable=False)
    ip = Column(String)
    user_agent = Column(String)
    created_at = Column(DateTime, nullable=False)


class Rotation(Base):
    __tablename__ = "rotations"
    id = Column(String, primary_key=True)
    account_id = Column(String, ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False)
    record_key = Column(String, nullable=False)
    created_at = Column(DateTime, nullable=False)


class RotationItem(Base):
    __tablename__ = "rotation_items"
    rotation_id = Column(String, ForeignKey("rotations.id", ondelete="CASCADE"), primary_key=True)
    record_id = Column(String, primary_key=True)
    ciphertext = Column(Text, nullable=False)
    iv = Column(String, nullable=False)
