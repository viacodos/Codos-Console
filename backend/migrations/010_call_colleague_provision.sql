CREATE TABLE IF NOT EXISTS cc_provision_operations (
    id varchar(64) PRIMARY KEY, owner varchar(128) NOT NULL, assistant_id varchar(64),
    phone_sid varchar(64), number varchar(64), phone_id varchar(64), stage varchar(32) NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_cc_provision_operations_assistant_id ON cc_provision_operations(assistant_id);
