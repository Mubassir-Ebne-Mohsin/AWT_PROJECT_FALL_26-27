# Inactive private-bootstrap runtime qualification

Packet SHA256: 25ea9ba73ac3e8855b5c95782a581c7d47e7dccb317406cbdba3e91787269891

Activation-plan SHA256: 510556a822167994943711e82d823332f5a5a71b0fbccef0fad5c5188a7f43f1

Read docs/REGION-LAB-STAGE9-M4-PRIVATE-BOOTSTRAP-2026-12-11.md for exact scope, evidence and limits. Five ABI/bootstrap cases only; the full 14-cell runtime/load campaign remains pending. No physical attempt authorized or consumed.

From the repository root, this command reads bytes only:

```powershell
& '.\docs\audit\region-lab-stage9-m4-private-bootstrap-20261211\Run-BootstrapQualification.ps1'
```

Do not pass -Execute or create an ACTIVE receipt before separate owner authorization of the exact packet and activation plan. The proposed attempt is consumed before embedded native/host preflight, including if a host gate fails. No rebuild or automatic retry.
