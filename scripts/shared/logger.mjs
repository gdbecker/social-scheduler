
import {
  formatLocalTime,
} from "./scheduling.mjs";

// ==================================================
// SENSITIVE VALUE REDACTION
// ==================================================

export function redact(
  value,
  env = process.env
) {
  let result = String(value);

  const secretValues = Object.entries(env)
    .filter(([key, secret]) => {
      return (
        /TOKEN|PASSWORD|SECRET|AUTH_CODE|(?:^|_)PAT(?:_|$)|API_KEY/i.test(key) &&
        typeof secret === "string" &&
        secret.length >= 4
      );
    })
    .map(([, secret]) => secret)
    .sort((a, b) => b.length - a.length);

  for (const secret of secretValues) {
    result = result
      .split(secret)
      .join("[REDACTED]");
  }

  result = result.replace(
    /(Bearer\s+)[^\s,;]+/gi,
    "$1[REDACTED]"
  );

  result = result.replace(
    /((?:access_token|client_secret|app_password|refresh_token|password|code)=)[^&\s]+/gi,
    "$1[REDACTED]"
  );

  return result;
}

// ==================================================
// LOGGING
// ==================================================

export function createLogger({
  timezone = "America/New_York",
  env = process.env,
} = {}) {
  function write(level, message) {
    const timestamp = new Date()
      .toISOString();

    // Prefix every line so arbitrary post text
    // cannot directly become a workflow command.

    const lines = redact(message, env)
      .split(/\r\n|\r|\n/);

    const output = lines.map(
      (line) =>
        `[${timestamp}] [${level}] ${line}`
    ).join("\n");

    if (level === "ERROR") {
      console.error(output);
    } else if (level === "WARN") {
      console.warn(output);
    } else {
      console.log(output);
    }
  }

  return {
    info(message) {
      write("INFO", message);
    },

    warn(message) {
      write("WARN", message);
    },

    error(message) {
      write("ERROR", message);
    },

    success(message) {
      write("SUCCESS", message);
    },

    section(title) {
      write(
        "INFO",
        `${"=".repeat(45)}\n${title}\n${"=".repeat(45)}`
      );
    },

    runtime() {
      const now = new Date();

      write("INFO", `UTC: ${now.toISOString()}`);

      write(
        "INFO",
        `Local: ${formatLocalTime(now, timezone)}`
      );

      write(
        "INFO",
        `Node.js: ${process.version}`
      );
    },

    summary(values) {
      write("INFO", "Execution Summary");

      for (
        const [key, value]
        of Object.entries(values)
      ) {
        if (
          typeof value !== "string" &&
          typeof value !== "number" &&
          typeof value !== "boolean"
        ) {
          throw new Error(
            "Summary values must be scalar."
          );
        }

        write(
          "INFO",
          `${key}: ${value}`
        );
      }
    },
  };
}
