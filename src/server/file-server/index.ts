import { Router, Request, Response, NextFunction } from 'express';
import { GameData } from '@server/timelines/game-data';
import path from 'path';
import fs from 'fs';
import { MODS_DIRECTORY } from '@common/paths';
import { FileGenerator, getGeneratorsMap, postGeneratorsMap } from '@server/file-generators';
import { MEDIA_DIRECTORY, readFile, toForwardSlash } from '@common/utils';
import { SettingsManager } from '@server/settings';
import { FileOverrider, OVERRIDERS, REGEX_OVERRIDERS } from './overriders';
import { getYellowString, logverbose } from '@server/logger';

/** Server that serves files to the game webpage and files in the game */
export class FileServer {
  /** Maps file route -> name of the mod that is using this route */
  private modFiles = new Map<string, string>();

  private overrider: FileOverrider;

  private dynamicFiles: Map<string, FileGenerator>

  private postGenerators: Map<string, FileGenerator>

  private queueMap: ReadonlyMap<String, number>;
  // queue system: files that have to be served in order will wait for the previous file to be sent
  // this could technically be "optimized" by having it be grouped for each IP as multiple concurrent requests would block each other
  private queues: Array<Promise<void>>;

  constructor(
    private gameData: GameData,
    private settings: SettingsManager,
    queuedGroups: Array<Set<String>>
  ) {
    this.dynamicFiles = getGeneratorsMap();
    this.postGenerators = postGeneratorsMap();

    this.updateModFiles();
    settings.mods.addListener(() => {
      this.updateModFiles();
    });

    this.overrider = new FileOverrider(gameData, settings, OVERRIDERS, REGEX_OVERRIDERS);

    const queueMap = new Map<String, number>();
    queuedGroups.forEach((set, i) => {
      set.forEach(str => queueMap.set(str, i));
    });
    this.queueMap = queueMap;
    this.queues = queuedGroups.map(_ => Promise.resolve());
  }

  private updateModFiles() {
    this.modFiles = new Map<string, string>();
    for (const mod of this.settings.mods.getActiveMods()) {
      mod.getFiles().forEach(file => {
        this.modFiles.set(toForwardSlash(file), mod.getName());
      })        
    }
  }

  private async getFile(route: string): Promise<Buffer | string | undefined> {
    let filePath;
    const modName = this.modFiles.get(route);
    if (modName !== undefined) {
      logverbose(getYellowString(`requesting ${route}, sending MODDED file`));
      filePath = path.join(MODS_DIRECTORY, modName, route);
    } else {
      filePath = this.gameData.lookupFile(route);
      if (filePath !== undefined) {
        if (typeof filePath !== 'string') {
          filePath = filePath(this.settings);
        }
        logverbose(`req ${route} -> send ${filePath}`);
        filePath = path.join(MEDIA_DIRECTORY, filePath);
      }
    }

    if (filePath === undefined) {
      const generator = this.dynamicFiles.get(route);
      if (generator !== undefined) {
        return generator(this.gameData, this.settings);
      }
    } else {
      return await readFile(filePath);
    }

    const websiteFile = path.join(MEDIA_DIRECTORY, `default/websites/${this.gameData.getWebsite()}/${route}`);
    if (fs.existsSync(websiteFile)) {
      return await readFile(websiteFile);
    }

    return undefined;
  }

  private sendFile(
    route: string,
    res: Response,
    next: NextFunction,
    onDone: (() => void) | null
  ): void {
    this.getFile(route).then((binary) => {
      if (binary === undefined) {
        next();
      } else {
        const split = route.split('.');
        // if less than 1, then there was no file extension
        // route with no file extension -> a GET request for an HTML file
        const type = split.length < 2 ? '.html' : route.split('.').pop();
        if (type === undefined) {
          throw new Error('Split somehow returned empty list');
        }
        
        this.overrider.override(route, binary).then((value) => {
          if (onDone !== null) {
            res.on('finish', onDone);
            res.on('close', onDone);
          }
          res.status(200).type(type).send(value);
        });
      }
    });
  }

  private queueFile(
    group: number,
    route: string,
    res: Response,
    next: NextFunction
  ): void {
    const prev = this.queues[group];
    this.queues[group] = new Promise<void>((resolve) => {
      prev.then(() => this.sendFile(route, res, next, () => resolve()));
    });
  }

  public getExpressRouter(): Router {
    const router = Router();

    // generic files (swfs, json, etc.)
    router.get('/*', (req: Request, res: Response, next: NextFunction) => {
      const route = req.params[0];
      const queueGroup = this.queueMap.get(route);

      if (queueGroup === undefined) {
        this.sendFile(route, res, next, null);
      } else {
        this.queueFile(queueGroup, route, res, next);
      }
    });
    router.post('/*', (req: Request, res, next) => {
      const generator = this.postGenerators.get(req.params[0]);
      if (generator === undefined) {
        next();
      } else {
        res.send(generator(this.gameData, this.settings));
      }
    });

    return router;
  }
}