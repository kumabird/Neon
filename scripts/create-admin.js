#!/usr/bin/env node
"use strict";

const readline = require("readline");
const bcrypt = require("bcryptjs");
const { Pool } = require("pg");

const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.error("Set DATABASE_URL before running this command.");
  process.exit(1);
}

const username = process.argv[2] || "";
if (!/^[A-Za-z0-9._-]{3,40}$/.test(username)) {
  console.error("Usage: npm run create-admin -- <username>");
  console.error("Username must be 3-40 characters: letters, numbers, dot, underscore or hyphen.");
  process.exit(1);
}

function askHidden(question) {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    stdout.write(question);
    if (!stdin.isTTY) {
      const rl = readline.createInterface({ input: stdin, output: stdout });
      rl.question("", answer => { rl.close(); resolve(answer); });
      return;
    }
    stdin.setRawMode(true);
    stdin.resume();
    let value = "";
    const onData = (char) => {
      const s = char.toString();
      if (s === "\u0003") process.exit(1);
      if (s === "\r" || s === "\n") {
        stdin.setRawMode(false);
        stdin.pause();
        stdin.removeListener("data", onData);
        stdout.write("\n");
        resolve(value);
      } else if (s === "\u007f") {
        value = value.slice(0, -1);
      } else if (s >= " ") {
        value += s;
      }
    };
    stdin.on("data", onData);
  });
}

(async () => {
  const password = await askHidden("Initial admin password (12+ characters): ");
  if (password.length < 12 || password.length > 200) {
    console.error("Password must be 12-200 characters.");
    process.exit(1);
  }
  const pool = new Pool({ connectionString: DATABASE_URL, ssl: { rejectUnauthorized: false } });
  try {
    const hash = await bcrypt.hash(password, 12);
    const result = await pool.query(
      `INSERT INTO users(username,password_hash,role)
       VALUES($1,$2,'admin') RETURNING id,username,role`,
      [username, hash]
    );
    console.log("Admin account created:", result.rows[0]);
  } catch (error) {
    if (error.code === "23505") console.error("That username already exists.");
    else console.error(error);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
