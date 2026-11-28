# Logo ZIP fixtures (SPEC 5.12)

| File        | Made by                               | What it covers                                          |
| ----------- | ------------------------------------- | ------------------------------------------------------- |
| `cp866.zip` | `node scripts/makeLogoZipFixtures.ts` | Russian names in CP866 without the UTF-8 flag, folders, |
|             |                                       | stored and deflated entries, a skipped `.txt`, a file   |
|             |                                       | without an exhibition. Names match the seed data.       |

Every `*.zip` here is also checked by `tests/unit/import/zipFixtures.test.ts`: its entry names
must decode to readable text.

**Still open:** a ZIP made with Windows Explorer ("Отправить → Сжатая ZIP-папка") on a PC with
a Russian locale, from files named like the seed exhibitions (e.g. `ТрансРоссия.png`). Add it
here as `explorer-ru.zip`. The shell's zip handler could not be driven from the development
session that built M8, so this archive has to come from a real PC.
