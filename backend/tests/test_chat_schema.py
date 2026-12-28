from sqlalchemy import text


def test_chat_tables_and_indexes_exist_before_first_turn(db):
    # Check the migration without calling the store, which can create missing tables.
    indexes = db.execute(text("""
        SELECT indexname FROM pg_indexes
        WHERE schemaname = 'pet_agent_harness'
    """)).scalars()
    assert {
        "pet_agent_conv_messages_pkey",
        "pet_agent_conv_entries_pkey",
        "pet_agent_conv_records_pkey",
        "pet_agent_conv_branches_pkey",
        "pet_agent_conv_entries_parent",
        "pet_agent_conv_entries_sha256",
        "pet_agent_conv_records_head",
        "pet_agent_conv_records_scope",
        "pet_agent_conv_records_updated_at",
        "pet_agent_conv_branches_entry",
    } <= set(indexes)
