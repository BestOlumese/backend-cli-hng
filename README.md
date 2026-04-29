# Insighta Labs+ CLI

The command-line interface for the Insighta Labs+ intelligence platform. This tool allows engineers and power users to manage profiles, perform natural language searches, and export data directly from the terminal.

## Installation

1. Navigate to the `cli` directory:
   ```bash
   cd cli
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Link the package globally:
   ```bash
   npm link
   ```

Now you can use the `insighta` command from anywhere.

## Authentication

The CLI uses GitHub OAuth with PKCE for secure authentication.

```bash
# Start the login flow (opens browser)
insighta login

# Check current login status
insighta whoami

# Logout
insighta logout
```

## Commands

### Profile Management

All profile commands are nested under `profiles`.

#### List Profiles
```bash
insighta profiles list
```
**Options:**
- `--gender <gender>`: Filter by gender
- `--country <country>`: Filter by country ID (e.g., NG, US)
- `--age-group <group>`: Filter by age group (e.g., adult, youth)
- `--min-age <age>` / `--max-age <age>`: Filter by age range
- `--sort-by <field>`: Sort by field (name, age, created_at)
- `--order <asc|desc>`: Sort order
- `--page <number>` / `--limit <number>`: Pagination

#### Natural Language Search
```bash
insighta profiles search "young females from nigeria"
```

#### Get Profile Details
```bash
insighta profiles get <profile-id>
```

#### Export Data
```bash
insighta profiles export --format csv
```

## Development

The CLI communicates with the backend API at `http://localhost:5000` by default. You can override this with an environment variable:

```bash
export INSIGHTA_API_URL=https://your-production-api.com
```
