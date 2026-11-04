-- A client-facing report is a different message from the free-scan report:
-- it carries an attached PDF and is sent by an operator from the workspace.
-- Reusing `scan_report` would make the delivery log lie about which template
-- produced the message.
ALTER TYPE "EmailKind" ADD VALUE 'site_report';
