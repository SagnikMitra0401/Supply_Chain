const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };

export function createLogger(level = 'info', sink = console) {
  const threshold = LEVELS[level] ?? LEVELS.info;

  const emit = (levelName, message, fields = {}) => {
    if (LEVELS[levelName] > threshold) return;
    const line = JSON.stringify({
      level: levelName,
      time: new Date().toISOString(),
      message,
      ...fields,
    });
    if (levelName === 'error') sink.error(line);
    else sink.log(line);
  };

  return {
    debug: (message, fields) => emit('debug', message, fields),
    info: (message, fields) => emit('info', message, fields),
    warn: (message, fields) => emit('warn', message, fields),
    error: (message, fields) => emit('error', message, fields),
  };
}
