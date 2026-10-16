const required = [
  "BACKUP_S3_ENDPOINT",
  "BACKUP_S3_BUCKET",
  "BACKUP_S3_ACCESS_KEY",
  "BACKUP_S3_SECRET_KEY",
];
const missing = required.filter((name) => !process.env[name]?.trim());

if (missing.length) {
  console.warn(JSON.stringify({
    level: "warning",
    event: "offsite_backup_not_configured",
    message: "No complete off-host backup destination is configured. Application startup, CI, and deployment continue; do not claim backup RPO/RTO coverage until a destination and restore test are verified.",
    missingConfiguration: missing,
  }));
} else {
  console.info(JSON.stringify({
    level: "info",
    event: "offsite_backup_destination_configured",
    message: "Backup destination variables are present. This status check does not prove a backup has run or a restore has succeeded; operational validation is still required.",
  }));
}
// Intentionally always exits successfully. Backup configuration is advisory until explicitly enabled.
