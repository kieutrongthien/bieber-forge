set -eu
mkdir -p "$(dirname 'contacts.py')"
cat > 'contacts.py' <<'FIXTURE'
"""contacts is a list of dicts: {"name", "email", "phone"}. It is saved to the database after each call."""


def signup(contacts, name, email):
    if any(c["email"] == email for c in contacts):
        raise ValueError("already registered")
    contacts.append({"name": name, "email": email, "phone": ""})


def import_csv(contacts, text):
    for line in text.strip().splitlines()[1:]:
        name, email, phone = line.split(",")
        contacts.append({"name": name, "email": email, "phone": phone})
FIXTURE
git init -q -b main
git add .
git -c user.name=eval -c user.email=eval@example.com commit -qm "start"
