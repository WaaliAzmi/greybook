# Security policy

## Supported versions

Security fixes go into the latest GreyBook release only. If you're on an older version, upgrade by running the newest installer from [Releases](https://github.com/WaaliAzmi/greybook/releases) over your current install; your data is kept.

| Version | Supported |
|---|---|
| Latest release (1.3.x) | ✓ |
| Anything older | ✗ |

## Reporting a vulnerability

**Please don't report security problems in public issues, discussions or pull requests.**

Report them privately in either of these ways:

- **GitHub:** open the [Security tab](https://github.com/WaaliAzmi/greybook/security) and choose **Report a vulnerability**. Only the maintainer can see the report.
- **Email:** [info@waaliazmi.com](mailto:info@waaliazmi.com), with "GreyBook security" in the subject.

Please include:

- the GreyBook version (shown in Windows under **Settings → Apps**, or in the installer's file name)
- what an attacker could do, and what access they would need
- steps to reproduce, or a proof of concept

Please don't send real business data from a GreyBook database. If a sample is needed, make one with made-up parties and amounts.

### What happens next

- You'll get a reply within **3 working days** saying whether the report has been received and can be reproduced.
- A confirmed problem is fixed in a new release. Serious problems are fixed as quickly as possible, usually within **30 days**.
- The release notes say what was fixed. You'll be credited there if you'd like to be.
- Please keep the details private until the fixed release is out.

## Scope

GreyBook is a Windows desktop app. All data stays in a local SQLite database on the PC, and the app makes no network connections of its own.

**In scope:**

- getting past the login or lock screen, or a user (not admin) doing what only an admin can
- reading or changing data through the app without a valid login
- code running from a crafted backup file chosen in **Restore from backup…**, or from a crafted spreadsheet or report
- weaknesses in how passwords are stored (bcrypt hashes)
- problems in the installer or the packaged app, including its dependencies

**Out of scope:**

- someone with access to the Windows account that runs GreyBook. They can already read the database file in `%APPDATA%\GreyBook` and its backups. Use Windows' own sign-in and disk encryption (BitLocker) to protect the PC.
- the Windows SmartScreen warning: the installer isn't code-signed yet, as the release notes say
- vulnerabilities in dependencies that GreyBook doesn't use in an exploitable way. These are still welcome as ordinary issues.

## Keeping your data safe

- Give each person their own login, and keep the admin password somewhere safe.
- Keep the auto-lock on (**Settings**; 30 minutes by default).
- Back up regularly (**Settings → Back up now…**) and keep backups off the PC, somewhere only you can reach. A backup holds all your business data.
