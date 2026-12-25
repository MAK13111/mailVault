const test = require('node:test')
const assert = require('node:assert/strict')
const net = require('node:net')
const { once } = require('node:events')
const { createInterface } = require('node:readline')
const { ImapFlow } = require('imapflow')
const { bulkHeaderNames } = require('../src/modules/mail/bulk-headers')
const { openFolder } = require('../src/modules/mailbox/mailbox-imap')

test('ImapFlow issues EXAMINE and PEEK on loopback, without changing flags', { timeout: 30000 }, async t => {
  const seen = [false, true]
  const commands = []
  const sockets = new Set()
  const server = net.createServer(socket => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.write('* PREAUTH [CAPABILITY IMAP4rev1] test server ready\r\n')
    createInterface({ input: socket }).on('line', line => {
      const [tag, verb] = line.split(' ')
      commands.push(line)
      const reply = text => socket.write(text + '\r\n')
      if (verb === 'CAPABILITY') reply('* CAPABILITY IMAP4rev1')
      else if (verb === 'LIST' || verb === 'LSUB') reply('* ' + verb + ' () "/" "INBOX"')
      else if (verb === 'EXAMINE') {
        reply('* FLAGS (\\Seen)')
        reply('* 2 EXISTS')
        reply('* OK [UIDVALIDITY 123] valid')
        reply('* OK [UIDNEXT 3] next')
        return reply(tag + ' OK [READ-ONLY] selected')
      } else if (verb === 'LOGOUT') {
        reply('* BYE closing')
      } else if (verb === 'UID' && / UID FETCH /i.test(line)) {
        const uid = Number(line.split(' ')[3])
        if (/BODY\.PEEK\[HEADER\.FIELDS/i.test(line)) {
          const fields = line.match(/HEADER\.FIELDS \(.*?\)/i)[0]
          const headers = 'List-Id: <fixture.example>\r\n\r\n'
          reply('* ' + uid + ' FETCH (UID ' + uid + ' BODY[' + fields + '] {' + headers.length + '}\r\n' + headers + ')')
          return reply(tag + ' OK complete')
        }
        const body = 'Sample message ' + uid
        if (/BODY\[\]/i.test(line)) seen[uid - 1] = true
        const flags = seen[uid - 1] ? '\\Seen' : ''
        reply('* ' + uid + ' FETCH (UID ' + uid + ' FLAGS (' + flags + ') BODY[] {' +
          body.length + '}\r\n' + body + ')')
      } else if (verb !== 'NOOP') return reply(tag + ' BAD unsupported')
      reply(tag + ' OK complete')
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const client = new ImapFlow({ host: '127.0.0.1', port: server.address().port,
    secure: false, doSTARTTLS: false, logger: false, disableAutoIdle: true, socketTimeout: 5000 })
  t.after(() => {
    client.close()
    for (const socket of sockets) socket.destroy()
    server.close()
  })
  await client.connect()
  assert.equal(await openFolder(client, 'INBOX'), '123')
  const [headerOnly] = await client.fetchAll('1', { uid: true, headers: bulkHeaderNames }, { uid: true })
  assert.match(String(headerOnly.headers), /List-Id: <fixture.example>/)
  assert.equal(headerOnly.source, undefined)
  const headerCommand = commands.find(line => /BODY\.PEEK\[HEADER\.FIELDS/i.test(line))
  assert.ok(headerCommand)
  for (const name of bulkHeaderNames) assert.ok(headerCommand.toLowerCase().includes(name))
  for (const uid of [1, 2]) {
    const mail = await client.fetchOne(uid, { flags: true, source: true }, { uid: true })
    assert.equal(mail.source.toString(), 'Sample message ' + uid)
    assert.equal(mail.flags.has('\\Seen'), uid === 2)
  }
  assert.equal(commands.filter(line => /BODY\.PEEK\[\]/i.test(line)).length, 2)
  assert.deepEqual(seen, [false, true])
  assert.ok(!commands.some(line => /\b(SELECT|STORE|MOVE|EXPUNGE|APPEND)\b/i.test(line)))
})
