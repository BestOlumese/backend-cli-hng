#!/usr/bin/env node

import { Command } from 'commander';
import axios from 'axios';
import open from 'open';
import pkceChallenge from 'pkce-challenge';
import http from 'http';
import url from 'url';
import fs from 'fs';
import path from 'path';
import os from 'os';
import chalk from 'chalk';
import Table from 'cli-table3';
import ora from 'ora';

const program = new Command();
const CONFIG_DIR = path.join(os.homedir(), '.insighta');
const CREDENTIALS_FILE = path.join(CONFIG_DIR, 'credentials.json');
const API_BASE_URL = process.env.INSIGHTA_API_URL || 'http://localhost:5000'; // Default to localhost

// Ensure config dir exists
if (!fs.existsSync(CONFIG_DIR)) {
  fs.mkdirSync(CONFIG_DIR);
}

const saveTokens = (tokens) => {
  fs.writeFileSync(CREDENTIALS_FILE, JSON.stringify(tokens, null, 2));
};

const getTokens = () => {
  if (fs.existsSync(CREDENTIALS_FILE)) {
    return JSON.parse(fs.readFileSync(CREDENTIALS_FILE));
  }
  return null;
};

const deleteTokens = () => {
  if (fs.existsSync(CREDENTIALS_FILE)) {
    fs.unlinkSync(CREDENTIALS_FILE);
  }
};

const refreshTokens = async () => {
  const tokens = getTokens();
  if (!tokens || !tokens.refresh_token) return null;

  try {
    const response = await axios.post(`${API_BASE_URL}/auth/refresh`, {
      refresh_token: tokens.refresh_token
    });
    saveTokens(response.data);
    return response.data.access_token;
  } catch (error) {
    deleteTokens();
    return null;
  }
};

const getApiClient = async () => {
  let tokens = getTokens();
  if (!tokens) return null;

  const client = axios.create({
    baseURL: API_BASE_URL,
    headers: {
      'X-API-Version': '1',
      'Authorization': `Bearer ${tokens.access_token}`
    }
  });

  client.interceptors.response.use(
    (response) => response,
    async (error) => {
      const originalRequest = error.config;
      if (error.response?.status === 401 && !originalRequest._retry) {
        originalRequest._retry = true;
        const newToken = await refreshTokens();
        if (newToken) {
          originalRequest.headers['Authorization'] = `Bearer ${newToken}`;
          return client(originalRequest);
        }
      }
      return Promise.reject(error);
    }
  );

  return client;
};

// --- Commands ---

program
  .name('insighta')
  .description('Insighta Labs+ CLI Tool')
  .version('1.0.0');

program
  .command('login')
  .description('Login to Insighta Labs+ via GitHub')
  .action(async () => {
    const pkce = await pkceChallenge();
    const state = Math.random().toString(36).substring(7);
    const callbackPort = 5555;
    const redirectUri = `http://localhost:${callbackPort}/callback`;

    const server = http.createServer(async (req, res) => {
      const queryObject = url.parse(req.url, true).query;
      if (req.url.startsWith('/callback')) {
        const { code, state: receivedState } = queryObject;

        if (receivedState !== state) {
          res.end('State mismatch error');
          return;
        }

        try {
          const spinner = ora('Exchanging code for tokens...').start();
          const response = await axios.post(`${API_BASE_URL}/auth/github/callback`, {
            code,
            state,
            code_verifier: pkce.code_verifier,
            redirect_uri: redirectUri
          });

          saveTokens(response.data);
          spinner.succeed(chalk.green('Login successful!'));
          res.end('Login successful! You can close this tab and return to the CLI.');
          
          const userResponse = await axios.get(`${API_BASE_URL}/api/profiles?limit=1`, {
              headers: { 
                  'Authorization': `Bearer ${response.data.access_token}`,
                  'X-API-Version': '1'
              }
          }).catch(() => null);
          
          console.log(`Logged in as ${chalk.cyan('user')}`); // Simplification since we don't have whoami yet
          process.exit(0);
        } catch (error) {
          console.error(chalk.red('Login failed:'), error.message);
          if (error.response) {
            console.error(chalk.red('Status:'), error.response.status);
            console.error(chalk.red('Data:'), JSON.stringify(error.response.data, null, 2));
          } else if (error.request) {
            console.error(chalk.red('No response received from:'), `${API_BASE_URL}/auth/github/callback`);
          }
          res.end('Login failed. Check CLI for details.');
          process.exit(1);
        }
      }
    }).listen(callbackPort, 'localhost');

    const authUrl = `${API_BASE_URL}/auth/github?state=${state}&code_challenge=${pkce.code_challenge}&code_challenge_method=S256&redirect_uri=${redirectUri}`;
    console.log(chalk.blue('Opening browser for GitHub authentication...'));
    await open(authUrl);
  });

program
  .command('logout')
  .description('Logout and clear credentials')
  .action(async () => {
    const tokens = getTokens();
    if (tokens) {
      try {
        await axios.post(`${API_BASE_URL}/auth/logout`, { refresh_token: tokens.refresh_token });
      } catch (e) {}
      deleteTokens();
      console.log(chalk.green('Logged out successfully.'));
    } else {
      console.log('Not logged in.');
    }
  });

program
  .command('whoami')
  .description('Show current user information')
  .action(async () => {
    const client = await getApiClient();
    if (!client) {
      console.log(chalk.yellow('You are not logged in. Run "insighta login" first.'));
      return;
    }
    try {
      const response = await client.get('/auth/me');
      const user = response.data.data;
      console.log(chalk.green('Logged in as:'));
      console.log(`${chalk.bold('Username:')} ${user.username}`);
      console.log(`${chalk.bold('Role:')}     ${user.role}`);
      console.log(`${chalk.bold('ID:')}       ${user.id}`);
    } catch (error) {
      console.log(chalk.red('Error: ' + (error.response?.data?.message || error.message)));
    }
  });

const profiles = program.command('profiles').description('Profile management');

profiles
  .command('list')
  .description('List all profiles')
  .option('--gender <gender>', 'Filter by gender')
  .option('--country <country>', 'Filter by country ID')
  .option('--age-group <group>', 'Filter by age group')
  .option('--min-age <age>', 'Minimum age')
  .option('--max-age <age>', 'Maximum age')
  .option('--sort-by <field>', 'Sort by field')
  .option('--order <order>', 'Sort order (asc/desc)')
  .option('--page <page>', 'Page number')
  .option('--limit <limit>', 'Records per page')
  .action(async (options) => {
    const client = await getApiClient();
    if (!client) return console.log(chalk.red('Please login first.'));

    const spinner = ora('Fetching profiles...').start();
    try {
      const response = await client.get('/api/profiles', { params: options });
      spinner.stop();

      const table = new Table({
        head: ['ID', 'Name', 'Gender', 'Age', 'Country', 'Created At'],
        colWidths: [38, 20, 10, 5, 10, 25]
      });

      response.data.data.forEach(p => {
        table.push([p.id, p.name, p.gender, p.age, p.country_id, p.created_at]);
      });

      console.log(table.toString());
      console.log(`Page ${response.data.page} of ${response.data.total_pages} (${response.data.total} total)`);
    } catch (error) {
      spinner.fail(chalk.red('Error: ' + (error.response?.data?.message || error.message)));
    }
  });

profiles
  .command('get <id>')
  .description('Get a single profile by ID')
  .action(async (id) => {
    const client = await getApiClient();
    if (!client) return;
    try {
      const response = await client.get(`/api/profiles/${id}`);
      console.log(JSON.stringify(response.data.data, null, 2));
    } catch (error) {
      console.log(chalk.red('Error: ' + (error.response?.data?.message || error.message)));
    }
  });

profiles
  .command('search <query>')
  .description('Search profiles using natural language')
  .action(async (query) => {
    const client = await getApiClient();
    if (!client) return;
    const spinner = ora('Searching...').start();
    try {
      const response = await client.get('/api/profiles/search', { params: { q: query } });
      spinner.stop();
      const table = new Table({ head: ['ID', 'Name', 'Gender', 'Age', 'Country'] });
      response.data.data.forEach(p => {
        table.push([p.id, p.name, p.gender, p.age, p.country_id]);
      });
      console.log(table.toString());
    } catch (error) {
      spinner.fail(chalk.red('Error: ' + (error.response?.data?.message || error.message)));
    }
  });

profiles
  .command('create')
  .option('--name <name>', 'Profile name')
  .description('Create a new profile (Admin only)')
  .action(async (options) => {
    const client = await getApiClient();
    if (!client) return;
    const spinner = ora('Creating profile...').start();
    try {
      const response = await client.post('/api/profiles', { name: options.name });
      spinner.succeed(chalk.green('Profile created!'));
      console.log(JSON.stringify(response.data.data, null, 2));
    } catch (error) {
      spinner.fail(chalk.red('Error: ' + (error.response?.data?.message || error.message)));
    }
  });

profiles
  .command('export')
  .option('--format <format>', 'Export format (csv)', 'csv')
  .option('--gender <gender>', 'Filter by gender')
  .option('--country <country>', 'Filter by country ID')
  .description('Export profiles to CSV')
  .action(async (options) => {
    const client = await getApiClient();
    if (!client) return;
    const spinner = ora('Exporting profiles...').start();
    try {
      const response = await client.get('/api/profiles/export', { params: options, responseType: 'text' });
      const filename = `profiles_${Date.now()}.csv`;
      fs.writeFileSync(path.join(process.cwd(), filename), response.data);
      spinner.succeed(chalk.green(`Exported to ${filename}`));
    } catch (error) {
      spinner.fail(chalk.red('Error: ' + (error.response?.data?.message || error.message)));
    }
  });

program.parse();
