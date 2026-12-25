"""add seller tables and fields

Revision ID: 76e3845f5592
Revises: 6e029a92dae6
Create Date: 2026-12-25 20:44:29.184865

"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = '76e3845f5592'
down_revision = '6e029a92dae6'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'seller_ai_inspections',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('product_id', sa.Uuid(), nullable=False),
        sa.Column('inspection_type', sa.Text(), nullable=False),
        sa.Column('target_field', sa.Text(), nullable=False),
        sa.Column('size_label', sa.Text(), nullable=True),
        sa.Column('current_value', sa.Text(), nullable=True),
        sa.Column('proposed_value', sa.Text(), nullable=True),
        sa.Column('applied_value', sa.Text(), nullable=True),
        sa.Column('crop_ref', sa.Text(), nullable=True),
        sa.Column('evidence_summary', sa.Text(), nullable=False),
        sa.Column('status', sa.Text(), server_default='pending', nullable=False),
        sa.Column('decision_note', sa.Text(), nullable=True),
        sa.Column('resolved_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint("inspection_type IN ('ai_extract', 'fit_correction')", name=op.f('ck_seller_ai_inspections_inspection_type')),
        sa.CheckConstraint("status IN ('pending', 'approved', 'modified', 'rejected')", name=op.f('ck_seller_ai_inspections_status')),
        sa.ForeignKeyConstraint(['product_id'], ['products.id'], name=op.f('fk_seller_ai_inspections_product_id_products')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_seller_ai_inspections')),
    )
    op.create_index(op.f('ix_seller_ai_inspections_product_id'), 'seller_ai_inspections', ['product_id'], unique=False)

    op.create_table(
        'seller_inquiries',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('product_id', sa.Uuid(), nullable=False),
        sa.Column('user_id', sa.Uuid(), nullable=True),
        sa.Column('cluster_key', sa.Text(), nullable=False),
        sa.Column('inquiry_type', sa.Text(), nullable=False),
        sa.Column('target_field', sa.Text(), nullable=True),
        sa.Column('size_label', sa.Text(), nullable=True),
        sa.Column('question_text', sa.Text(), nullable=False),
        sa.Column('buyer_label', sa.Text(), nullable=False),
        sa.Column('status', sa.Text(), server_default='pending_seller', nullable=False),
        sa.Column('ai_answer', sa.Text(), nullable=True),
        sa.Column('seller_answer', sa.Text(), nullable=True),
        sa.Column('evidence_source', sa.Text(), nullable=True),
        sa.Column('resolved_value', sa.Text(), nullable=True),
        sa.Column('ingredient_confirm_status', sa.Text(), server_default='unconfirmed', nullable=False),
        sa.Column('waiting_pet_count', sa.Integer(), server_default='0', nullable=False),
        sa.Column('answered_at', sa.DateTime(timezone=True), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint("ingredient_confirm_status IN ('unconfirmed', 'pending_review', 'confirmed_included', 'confirmed_excluded')", name=op.f('ck_seller_inquiries_ingredient_confirm_status')),
        sa.CheckConstraint("inquiry_type IN ('size_missing', 'ingredient_source', 'measure_basis', 'general')", name=op.f('ck_seller_inquiries_inquiry_type')),
        sa.CheckConstraint("status IN ('pending_seller', 'ai_answered', 'seller_resolved')", name=op.f('ck_seller_inquiries_status')),
        sa.CheckConstraint('waiting_pet_count >= 0', name=op.f('ck_seller_inquiries_waiting_pet_count')),
        sa.ForeignKeyConstraint(['product_id'], ['products.id'], name=op.f('fk_seller_inquiries_product_id_products')),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_seller_inquiries_user_id_users'), ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_seller_inquiries')),
    )
    op.create_index(op.f('ix_seller_inquiries_product_id'), 'seller_inquiries', ['product_id'], unique=False)
    op.create_index(op.f('ix_seller_inquiries_user_id'), 'seller_inquiries', ['user_id'], unique=False)
    op.create_index(op.f('ix_seller_inquiries_cluster_key'), 'seller_inquiries', ['cluster_key'], unique=False)

    op.create_table(
        'seller_spec_cells',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('product_id', sa.Uuid(), nullable=False),
        sa.Column('size_label', sa.Text(), nullable=False),
        sa.Column('measure_key', sa.Text(), nullable=False),
        sa.Column('extracted_value', sa.Text(), nullable=True),
        sa.Column('confirmed_value', sa.Text(), nullable=True),
        sa.Column('confidence', sa.Numeric(asdecimal=False), nullable=True),
        sa.Column('cell_status', sa.Text(), nullable=False),
        sa.Column('anomaly_reason', sa.Text(), nullable=True),
        sa.Column('crop_ref', sa.Text(), nullable=True),
        sa.Column('measure_basis', sa.Text(), server_default='unknown', nullable=False),
        sa.Column('is_published_synced', sa.Boolean(), server_default='false', nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint("cell_status IN ('verified', 'pending_anomaly', 'pending_low_confidence', 'missing_fixed', 'approved', 'rejected')", name=op.f('ck_seller_spec_cells_cell_status')),
        sa.CheckConstraint("measure_basis IN ('single_x2', 'circumference', 'unknown')", name=op.f('ck_seller_spec_cells_measure_basis')),
        sa.ForeignKeyConstraint(['product_id'], ['products.id'], name=op.f('fk_seller_spec_cells_product_id_products')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_seller_spec_cells')),
        sa.UniqueConstraint('product_id', 'size_label', 'measure_key', name=op.f('uq_seller_spec_cells_product_id')),
    )
    op.create_index(op.f('ix_seller_spec_cells_product_id'), 'seller_spec_cells', ['product_id'], unique=False)

    op.create_table(
        'seller_stores',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('user_id', sa.Uuid(), nullable=True),
        sa.Column('store_name', sa.Text(), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_seller_stores_user_id_users')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_seller_stores')),
        sa.UniqueConstraint('user_id', name=op.f('uq_seller_stores_user_id')),
    )

    op.create_table(
        'seller_product_configs',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('product_id', sa.Uuid(), nullable=False),
        sa.Column('store_id', sa.Uuid(), nullable=False),
        sa.Column('sale_status', sa.Text(), server_default='pending_review', nullable=False),
        sa.Column('category_detail', sa.Text(), nullable=True),
        sa.Column('published_spec_version', sa.Integer(), server_default='1', nullable=False),
        sa.Column('ai_extract_status', sa.Text(), server_default='idle', nullable=False),
        sa.Column('search_keywords', postgresql.JSONB(none_as_null=True, astext_type=sa.Text()), nullable=False),
        sa.Column('notice_info', postgresql.JSONB(none_as_null=True, astext_type=sa.Text()), nullable=False),
        sa.Column('shipping_policy', postgresql.JSONB(none_as_null=True, astext_type=sa.Text()), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint("sale_status IN ('on_sale', 'sold_out', 'pending_review')", name=op.f('ck_seller_product_configs_sale_status')),
        sa.CheckConstraint("ai_extract_status IN ('idle', 'needs_review', 'verified', 'unconfirmed')", name=op.f('ck_seller_product_configs_ai_extract_status')),
        sa.CheckConstraint('published_spec_version >= 1', name=op.f('ck_seller_product_configs_published_spec_version')),
        sa.ForeignKeyConstraint(['product_id'], ['products.id'], name=op.f('fk_seller_product_configs_product_id_products')),
        sa.ForeignKeyConstraint(['store_id'], ['seller_stores.id'], name=op.f('fk_seller_product_configs_store_id_seller_stores')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_seller_product_configs')),
        sa.UniqueConstraint('product_id', name=op.f('uq_seller_product_configs_product_id')),
    )
    op.create_index(op.f('ix_seller_product_configs_store_id'), 'seller_product_configs', ['store_id'], unique=False)

    op.create_table(
        'seller_daily_sales',
        sa.Column('id', sa.Uuid(), nullable=False),
        sa.Column('store_id', sa.Uuid(), nullable=False),
        sa.Column('sales_date', sa.Date(), nullable=False),
        sa.Column('order_count', sa.Integer(), server_default='0', nullable=False),
        sa.Column('revenue', sa.Integer(), server_default='0', nullable=False),
        sa.Column('delivered_count', sa.Integer(), server_default='0', nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.CheckConstraint('order_count >= 0', name=op.f('ck_seller_daily_sales_order_count')),
        sa.CheckConstraint('revenue >= 0', name=op.f('ck_seller_daily_sales_revenue')),
        sa.CheckConstraint('delivered_count >= 0', name=op.f('ck_seller_daily_sales_delivered_count')),
        sa.ForeignKeyConstraint(['store_id'], ['seller_stores.id'], name=op.f('fk_seller_daily_sales_store_id_seller_stores')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_seller_daily_sales')),
        sa.UniqueConstraint('store_id', 'sales_date', name=op.f('uq_seller_daily_sales_store_id')),
    )
    op.create_index(op.f('ix_seller_daily_sales_store_id'), 'seller_daily_sales', ['store_id'], unique=False)

    op.create_index(op.f('ix_orders_created_at'), 'orders', ['created_at'], unique=False)

    op.add_column('order_items', sa.Column('status', sa.Text(), server_default='new', nullable=False))
    op.add_column('order_items', sa.Column('carrier', sa.Text(), nullable=True))
    op.add_column('order_items', sa.Column('tracking_number', sa.Text(), nullable=True))
    op.add_column('order_items', sa.Column('confirmed_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('order_items', sa.Column('shipped_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('order_items', sa.Column('delivered_at', sa.DateTime(timezone=True), nullable=True))
    op.create_index(op.f('ix_order_items_status'), 'order_items', ['status'], unique=False)
    op.create_check_constraint(
        op.f('ck_order_items_status'),
        'order_items',
        "status IN ('new', 'preparing', 'shipping', 'delivered')",
    )

    op.add_column('reviews', sa.Column('seller_reply', sa.Text(), nullable=True))
    op.add_column('reviews', sa.Column('seller_replied_at', sa.DateTime(timezone=True), nullable=True))
    op.add_column('reviews', sa.Column('seller_reply_updated_at', sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column('reviews', 'seller_reply_updated_at')
    op.drop_column('reviews', 'seller_replied_at')
    op.drop_column('reviews', 'seller_reply')

    op.drop_constraint(op.f('ck_order_items_status'), 'order_items', type_='check')
    op.drop_index(op.f('ix_order_items_status'), table_name='order_items')
    op.drop_column('order_items', 'delivered_at')
    op.drop_column('order_items', 'shipped_at')
    op.drop_column('order_items', 'confirmed_at')
    op.drop_column('order_items', 'tracking_number')
    op.drop_column('order_items', 'carrier')
    op.drop_column('order_items', 'status')

    op.drop_index(op.f('ix_orders_created_at'), table_name='orders')

    op.drop_index(op.f('ix_seller_daily_sales_store_id'), table_name='seller_daily_sales')
    op.drop_table('seller_daily_sales')

    op.drop_index(op.f('ix_seller_product_configs_store_id'), table_name='seller_product_configs')
    op.drop_table('seller_product_configs')
    op.drop_table('seller_stores')

    op.drop_index(op.f('ix_seller_spec_cells_product_id'), table_name='seller_spec_cells')
    op.drop_table('seller_spec_cells')

    op.drop_index(op.f('ix_seller_inquiries_cluster_key'), table_name='seller_inquiries')
    op.drop_index(op.f('ix_seller_inquiries_user_id'), table_name='seller_inquiries')
    op.drop_index(op.f('ix_seller_inquiries_product_id'), table_name='seller_inquiries')
    op.drop_table('seller_inquiries')

    op.drop_index(op.f('ix_seller_ai_inspections_product_id'), table_name='seller_ai_inspections')
    op.drop_table('seller_ai_inspections')
