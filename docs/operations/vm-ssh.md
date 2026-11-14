# Connecting to the VM over SSH

SSH gives you a PowerShell prompt on the university VM (`ISE-NODEJS-W15`) from your own laptop, without
opening Remote Desktop. It's also how Claude Code runs commands on the VM for you.

- **Who needs it:** team members who work on the VM (deploys, checks, the database).
- **What you need:** the BGU VPN, and one team member who already has VM access to add your key.
- **How it's protected:** key login only. Password login is turned off. Port 22 is blocked from the internet by BGU's
  network firewall, so SSH works only over the VPN.

Each person has their **own** key. Never share a private key, and never commit one to git.

## 1. Create your key (once, on your laptop)

### Windows (PowerShell)

Windows 10/11 already include the SSH tools.

```powershell
ssh-keygen -t ed25519 -f "$HOME\.ssh\velodrome_vm" -C "<your-name> velodrome-vm"
```

**Optional: type the passphrase once per login instead of on every connection.** In PowerShell **as
Administrator**:

```powershell
Get-Service ssh-agent | Set-Service -StartupType Automatic
Start-Service ssh-agent
```

Then in a normal PowerShell: `ssh-add "$HOME\.ssh\velodrome_vm"`.

### Mac (Terminal)

macOS includes the SSH tools.

```bash
ssh-keygen -t ed25519 -f ~/.ssh/velodrome_vm -C "<your-name> velodrome-vm"
ssh-add --apple-use-keychain ~/.ssh/velodrome_vm
```

The second line stores the passphrase in your macOS Keychain, so you don't type it on every connection.

### Both

When asked, type a **passphrase**. The key gives admin access to the VM, so it should not work without one.
This creates two files in your `.ssh` folder:

| File | What it is |
|---|---|
| `velodrome_vm` | Private key. Stays on your laptop. Never send it to anyone. |
| `velodrome_vm.pub` | Public key. Safe to share; it goes on the VM. |

## 2. Send your public key to a team member who has access

Windows: `Get-Content "$HOME\.ssh\velodrome_vm.pub"`. Mac: `cat ~/.ssh/velodrome_vm.pub`
(or `pbcopy < ~/.ssh/velodrome_vm.pub` to copy it straight to the clipboard).

Send the one line it prints (it starts with `ssh-ed25519`) on the team chat.

## 3. Add the key on the VM (done by someone who already has access)

Over SSH or in Remote Desktop, in PowerShell **as Administrator**. Replace the text in quotes with the line
you received:

```powershell
$keys = 'C:\ProgramData\ssh\administrators_authorized_keys'
Add-Content -Path $keys -Encoding ascii -Value 'ssh-ed25519 AAAA... name velodrome-vm'
icacls.exe $keys /inheritance:r /grant '*S-1-5-32-544:F' /grant '*S-1-5-18:F'
```

The `icacls` line keeps the file readable only by Administrators and SYSTEM. If anyone else can read it,
the SSH server ignores the file and nobody can log in. No restart is needed.

## 4. Add a shortcut on your laptop

Open (or create) your SSH config file in a text editor:
- **Windows:** `notepad "$HOME\.ssh\config"` (save it without a `.txt` extension).
- **Mac:** `touch ~/.ssh/config; chmod 600 ~/.ssh/config; open -e ~/.ssh/config`.

Add this block. **Mac users also add the last two lines**; Windows users leave them out (Windows' SSH
doesn't know `UseKeychain` and stops with an error):

```
# Velodrome university VM (needs BGU VPN)
Host velodrome-vm
    HostName 132.73.84.222
    User user
    IdentityFile ~/.ssh/velodrome_vm
    IdentitiesOnly yes
    ConnectTimeout 10
    ServerAliveInterval 15
    # Mac only:
    UseKeychain yes
    AddKeysToAgent yes
```

`~` means your home folder on Windows too.

## 5. Connect

Connect to the BGU VPN, then:

```powershell
ssh velodrome-vm
```

The first time, SSH shows the VM's fingerprint and asks whether to trust it. Type `yes`. You get a
PowerShell prompt on the VM. Type `exit` to leave.

Run one command without staying logged in:

```powershell
ssh velodrome-vm hostname
```

It should print `ise-nodejs-w15`.

On the VM you're in **Windows PowerShell 5.1**, whatever your laptop runs. Paths look like `C:\VelodromeApp`,
and commands are PowerShell (`Get-Service`, `Get-Content`), not bash.

### Copying files

`scp` works the same on Windows and Mac. Windows paths on the VM are written with forward slashes and a leading
`/`:

```bash
scp notes.txt "velodrome-vm:/C:/Users/User/Desktop/"          # laptop -> VM
scp "velodrome-vm:/C:/VelodromeApp/prod/deployed.log" .       # VM -> laptop
```

Files copied from the VM may contain secrets or rider data: keep them out of the repo and delete them when done.

## Problems

| You see | Cause | Fix |
|---|---|---|
| `Connection timed out` | VPN is off, or the VM is down | Connect the VPN. Check that Remote Desktop still works. |
| `Bad configuration option: usekeychain` (Windows) | The Mac-only lines are in the config | Remove `UseKeychain` and `AddKeysToAgent` from `~/.ssh/config`. |
| Mac asks for the passphrase every time | The key isn't in the Keychain | `ssh-add --apple-use-keychain ~/.ssh/velodrome_vm` |
| `Permission denied (publickey)` | Your key isn't on the VM, or the key file's permissions are wrong | Ask for step 3 again. The person adding it should run the `icacls` line too. |
| Asks for a password | Wrong key file or user name | Check `IdentityFile` and `User user` in step 4. |
| `WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED` | The VM was reinstalled, or something is wrong | **Don't** continue. Ask the team before running `ssh-keygen -R 132.73.84.222`. |

## Removing someone's access

On the VM, as Administrator, open `C:\ProgramData\ssh\administrators_authorized_keys` in Notepad, delete
that person's line (the name at the end of the line tells you whose it is) and save. It takes effect on
their next login.

## How the VM side was set up (2026-11-14, for reference)

- Windows' built-in OpenSSH Server, service `sshd`, starts automatically.
- `C:\ProgramData\ssh\sshd_config`: `PasswordAuthentication no` and `KbdInteractiveAuthentication no`, so
  only keys work. The original file is kept as `sshd_config.bak`.
- PowerShell is the default shell over SSH (registry `HKLM:\SOFTWARE\OpenSSH`, value `DefaultShell`).
- The Windows Firewall rule `OpenSSH-Server-In-TCP` allows port 22. BGU's network firewall blocks it from the
  internet (checked 2026-11-14: without VPN port 22 times out while 443 answers).
- Users in the VM's Administrators group read their keys from `administrators_authorized_keys`, not from
  their own profile folder.
