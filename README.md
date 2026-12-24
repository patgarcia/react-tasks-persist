# checklist

A simple checklist. Cross something out and it breaks into letters that pile up at the bottom of the page. Click a letter and its task flies back together.

- Drag across a task to cross it out, click it to edit, paste several lines to add them all
- Fewer tasks, bigger letters
- Saved in the browser, in sync between tabs
- "Take it anywhere" gives the list a link and a QR code. Every device with the link sees the same list, live, and can edit it

## Where shared lists are kept

There is no account, database or backend. Each list makes up a random secret and everything comes from it: a signing key (where the list is stored) and an encryption key (who can read it). The list is compressed, encrypted in the browser with AES-GCM, and left on six public [Nostr](https://nostr.com) relays. The link carries the secret after the `#`, which browsers never send to a server.

Anyone with the link can read and change the list, so treat it like a key. Relays are free and promise nothing, so every device keeps its own copy and puts the list back if a relay loses it. Changes merge per task, newest wins.

## Develop

```
yarn
yarn dev
yarn build
```

The contents of `dist/` are what [patgarcia/checklist](https://github.com/patgarcia/checklist) serves at https://patricio.work/checklist/. Built with TypeScript, React, Matter.js and nostr-tools.
