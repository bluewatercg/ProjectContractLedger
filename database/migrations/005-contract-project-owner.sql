SET @add_project_owner = IF(
  EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'contracts' AND column_name = 'project_owner'
  ),
  'SELECT 1',
  'ALTER TABLE contracts ADD COLUMN project_owner VARCHAR(255) NULL COMMENT ''项目负责人'''
);
PREPARE add_project_owner FROM @add_project_owner;
EXECUTE add_project_owner;
DEALLOCATE PREPARE add_project_owner;
