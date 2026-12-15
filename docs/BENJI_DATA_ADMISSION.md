# Benji exact research-data admission

The durable queue and paid proposal adapter require the exact normalized dataset SHA-256, symbol and source to match a row in research.lab_data_manifests linked to a verified research.dataset_inventory entry. No automatically approved manifests. The row must be entered by a reviewer only after verifying the archived payload, normalization, adjustment, independent exchange calendar, completeness, date availability and reproducibility. The provenance JSON should identify the verified chunks/objects and normalization tool version. Do not approve synthetic fixtures or externally supplied "verified" flags as real market data.

The archive remains unverified as of Dec 15. The table is intentionally empty until independent review of real data. No production reads or modifications in this migration.
