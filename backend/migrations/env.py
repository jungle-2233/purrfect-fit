from alembic import context

from app.core.db import Base, engine, import_models

import_models()

if context.is_offline_mode():
    raise SystemExit("--sql 모드는 지원하지 않습니다. DB를 켜고 실행하세요.")

with engine.connect() as connection:
    context.configure(connection=connection, target_metadata=Base.metadata)
    with context.begin_transaction():
        context.run_migrations()
