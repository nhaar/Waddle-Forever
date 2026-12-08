import express from 'express';

import { FileServer } from "@server/file-server";
import { SettingsManager } from "@server/settings";
import { GameData } from "@server/timelines/game-data";
import { HTTP_PORT } from '@common/constants';
import { PhpServer } from './php-server';
import { PenguinRepository } from '@server/database/database';
import { GROUPS_TO_SERVE_IN_ORDER } from '@server/game-data/file-order-fix';

export class HttpServer {
  private fileServer: FileServer;
  private phpServer: PhpServer;

  constructor(gameData: GameData, settings: SettingsManager, db: PenguinRepository) {
    this.fileServer = new FileServer(gameData, settings, GROUPS_TO_SERVE_IN_ORDER);
    this.phpServer = new PhpServer(settings, db, gameData);
  }

  public async setupServer() {
    const app = express();
    app.use(this.fileServer.getExpressRouter());
    app.use(this.phpServer.getExpressRouter());

    await new Promise<void>((resolve, reject) => {
      app.listen(HTTP_PORT, () => {
        console.log(`HTTP server listening on port ${HTTP_PORT}`);
        resolve();
      }).on('error', (err) => {
        reject(err)
      })
    })
  }
}