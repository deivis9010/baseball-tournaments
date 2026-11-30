import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { Logger } from '@nestjs/common';
import { createConnection } from 'mongoose';
import { logConnectionEvents } from '../../../../src/core/database/connection-events';

describe('logConnectionEvents', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('logs when the connection is established', () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    // Never opened: the events are emitted by hand.
    const connection = createConnection();
    logConnectionEvents(connection);

    connection.emit('connected');

    expect(log).toHaveBeenCalledWith(expect.stringMatching(/^Connected to /));
  });

  it('warns when the connection is lost', () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const connection = createConnection();
    logConnectionEvents(connection);

    connection.emit('disconnected');

    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^Disconnected from /));
  });

  it('logs when the connection comes back', () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const connection = createConnection();
    logConnectionEvents(connection);

    connection.emit('reconnected');

    expect(log).toHaveBeenCalledWith(expect.stringMatching(/^Reconnected to /));
  });

  it('never logs the URI, which may hold credentials', () => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const connection = createConnection();
    logConnectionEvents(connection);

    connection.emit('connected');

    expect(JSON.stringify(log.mock.calls)).not.toMatch(/mongodb(\+srv)?:\/\//);
  });
});
