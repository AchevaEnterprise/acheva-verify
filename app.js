/**
 * The Acheva document verifier.
 *
 * Plain JavaScript, no framework and no build step. This is one screen that
 * people open from a phone camera, often on slow mobile data — a framework
 * runtime would cost more than the whole page does.
 */
(function () {
  'use strict';

  var API = (window.ACHEVA && window.ACHEVA.apiUrl) || 'https://acheva-nestjs-staging.up.railway.app';
  API = API.replace(/\/+$/, '');

  var form = document.getElementById('verify-form');
  var input = document.getElementById('serial');
  var submit = document.getElementById('submit');
  var output = document.getElementById('output');
  var brandLine = document.getElementById('brand');

  // ── Who issued it (2026-12-24) ──────────────────────────────────────────

  /**
   * The issuer the API names with each document: Acheva, or the partner
   * whose university issued it. The page speaks in that name and colour, so
   * a partner's university's paper never reads as Acheva's.
   */
  var ACHEVA_ISSUER = { name: 'Acheva', primary: '#2793FF', logoUrl: null, isAcheva: true };
  var issuer = ACHEVA_ISSUER;

  function issuerName() {
    return issuer.name || 'Acheva';
  }

  var HEX = /^#([0-9a-f]{6})$/i;

  /** `#RRGGBB` mixed toward white (amount > 0) or black (amount < 0). */
  function mix(hex, amount) {
    var match = HEX.exec(hex || '');
    if (!match) return hex;
    var value = parseInt(match[1], 16);
    var target = amount < 0 ? 0 : 255;
    var share = Math.abs(amount);
    return (
      '#' +
      [(value >> 16) & 255, (value >> 8) & 255, value & 255]
        .map(function (channel) {
          return Math.round(channel + (target - channel) * share)
            .toString(16)
            .padStart(2, '0');
        })
        .join('')
    );
  }

  /** The issuer of the document on screen; Acheva's (this page's own) when none is. */
  function applyIssuer(next) {
    issuer = next && next.name ? next : ACHEVA_ISSUER;
    var name = issuerName();
    document.title = 'Verify a document — ' + name;
    brandLine.textContent = '';
    if (issuer.logoUrl && !issuer.isAcheva) {
      var logo = el('img', 'brand__logo');
      logo.src = issuer.logoUrl;
      logo.alt = name;
      // A logo that does not load leaves the name.
      logo.onerror = function () {
        brandLine.textContent = name.toUpperCase();
      };
      brandLine.appendChild(logo);
    } else {
      brandLine.textContent = name.toUpperCase();
    }
    brandLine.hidden = false;
    Array.prototype.forEach.call(document.querySelectorAll('[data-issuer]'), function (node) {
      node.textContent = name;
    });
    var root = document.documentElement.style;
    if (!issuer.isAcheva && HEX.test(issuer.primary || '')) {
      root.setProperty('--brand', issuer.primary);
      root.setProperty('--brand-dark', mix(issuer.primary, -0.3));
      root.setProperty('--brand-tint', mix(issuer.primary, 0.9));
    } else {
      root.removeProperty('--brand');
      root.removeProperty('--brand-dark');
      root.removeProperty('--brand-tint');
    }
  }

  // ── Helpers ─────────────────────────────────────────────────────────────

  /**
   * Everything on this page comes from the API, but it is rendered into a
   * public document — so every value goes through here. `textContent` rather
   * than string-building HTML: no interpolation means nothing to escape wrong.
   */
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  /** dd/mm/yyyy, matching the printed sheet. */
  function formatDate(iso) {
    if (!iso) return '—';
    var date = new Date(iso);
    if (isNaN(date.getTime())) return '—';
    var dd = String(date.getDate()).padStart(2, '0');
    var mm = String(date.getMonth() + 1).padStart(2, '0');
    return dd + '/' + mm + '/' + date.getFullYear();
  }

  /** Blank rather than 0 — an unscored cell is empty on the paper too. */
  function score(value) {
    return value === null || value === undefined ? '' : String(value);
  }

  function unit(org) {
    if (!org) return '—';
    return org.code || org.name || '—';
  }

  /**
   * The office that signed, named to its unit exactly as the sheet prints it.
   * A Head is named to their OWN department when the copy records it: on an
   * external cohort the course's Head and the receiving Head both approve
   * (2026-12-10). Older copies fall back to the students' department.
   */
  function officeLabel(role, sheet, approval) {
    if (role === 'HOD') return 'HOD ' + unit((approval && approval.unit) || sheet.department);
    if (role === 'DEAN') return 'Dean of ' + unit(sheet.offeringSchool);
    if (role === 'COURSE_COORDINATOR') return 'Examiner(s)';
    return role;
  }

  /**
   * The serial this page was opened for.
   *
   * The path is the primary form because that is what the QR encodes and it
   * reads well on paper. `?s=` and `#` are accepted too, so the page still
   * works on a static host with no rewrite rules configured.
   */
  function serialFromUrl() {
    var fromPath = decodeURIComponent(
      window.location.pathname.replace(/^\/+/, '')
    ).trim();
    if (fromPath && fromPath.toLowerCase() !== 'index.html') return fromPath;

    var query = new URLSearchParams(window.location.search).get('s');
    if (query) return query.trim();

    return decodeURIComponent(window.location.hash.replace(/^#/, '')).trim();
  }

  // ── Rendering ───────────────────────────────────────────────────────────

  function renderVerdict(result) {
    var box = el('div', 'verdict');

    if (result.status === 'NOT_FOUND') {
      box.className = 'verdict verdict--absent';
      box.appendChild(el('h2', null, 'No document with this serial'));
      box.appendChild(
        el(
          'p',
          null,
          'No document has been issued with that serial. Check for a ' +
            'typing mistake first — the letters O, I and L never appear in a ' +
            'real serial, so if you read one of those it was probably a 0, 1 ' +
            'or 7. If the serial is definitely right, treat the document as ' +
            'unverified.'
        )
      );
      return box;
    }

    if (result.status === 'REVOKED') {
      box.className = 'verdict verdict--warning';
      box.appendChild(el('h2', null, 'Withdrawn — do not rely on this document'));
      box.appendChild(
        el(
          'p',
          null,
          'This document was issued by ' +
            issuerName() +
            ' on ' +
            formatDate(result.issuedAt) +
            ' and has since been withdrawn' +
            (result.revokedReason ? ': ' + result.revokedReason : '') +
            '. Ask the issuing department for a current copy.'
        )
      );
      return box;
    }

    box.className = 'verdict verdict--genuine';
    var isReceipt = result.kind === 'RECEIPT';
    box.appendChild(
      el(
        'h2',
        null,
        isReceipt
          ? 'Genuine — a payment received through ' + issuerName()
          : 'Genuine — issued by ' + issuerName() + ' on ' + formatDate(result.issuedAt)
      )
    );
    // "Genuine" is never the whole answer: a serial proves the issuer issued the
    // document, not that the paper was not altered afterwards. The comparison
    // below is the actual check, so the page always asks for it.
    box.appendChild(
      el(
        'p',
        null,
        isReceipt
          ? 'Now compare the receipt below with the one in your hand. They must ' +
              'match exactly — the name, the amount, the reference and the date. ' +
              'A genuine serial proves ' +
              issuerName() +
              ' recorded this payment; it cannot ' +
              'tell you whether the paper you are holding was altered afterwards.'
          : 'Now compare the document below with the one in your hand. They must ' +
              'match exactly — the names, the scores and the totals. A genuine ' +
              'serial proves ' +
              issuerName() +
              ' issued this document; it cannot tell you ' +
              'whether the paper you are holding was altered afterwards.'
      )
    );

    var stage = result.kind === 'DVC_SHEET' && result.document ? result.document.stage : null;
    if (stage && stage !== 'APPROVED') {
      // A genuine copy of a sheet that is not yet the official record must
      // never read as one: say so above anything else.
      box.appendChild(
        el('p', 'note', 'This copy is not the official result. ' + (result.document.stageText || ''))
      );
    }

    if (result.supersededByNewerRecord) {
      box.appendChild(
        el(
          'p',
          'note',
          result.kind === 'DVC_SHEET'
            ? 'A newer copy of this sheet has since been downloaded — it may ' +
                'have been approved further, or rebuilt, since your copy was ' +
                'printed. What is shown below is what your copy said.'
            : 'A newer copy of this result has since been issued — a score may ' +
                'have been moderated after your copy was printed. What is shown ' +
                'below is what your copy said when it was issued.'
        )
      );
    }

    return box;
  }

  var COLUMNS = [
    ['SN', function (e) { return e.serial; }, 'num'],
    ['Names', function (e) { return e.fullName; }, 'name'],
    ['Reg. No.', function (e) { return e.registrationNumber; }, ''],
    ['Program', function (e) { return e.programme; }, ''],
    ['Test', function (e) { return score(e.test); }, 'num'],
    ['*Lab', function (e) { return score(e.lab); }, 'num'],
    ['Exam', function (e) { return score(e.exam); }, 'num'],
    ['Total', function (e) { return score(e.total); }, 'num'],
    ['Grade', function (e) { return e.grade || ''; }, 'num'],
    ['Remark', function (e) { return e.status || ''; }, 'num'],
  ];

  function renderSheet(sheet) {
    var section = el('section', 'sheet');

    var head = el('div', 'sheet__head');
    head.appendChild(el('h2', null, (sheet.institution || '').toUpperCase()));
    head.appendChild(el('p', null, 'OFFICIAL GRADE REPORT'));
    section.appendChild(head);

    // Same order as the printed sheet — the reader is comparing the two line
    // by line, and a different arrangement makes that harder than it needs be.
    var meta = el('dl', 'meta');
    [
      ['School of Student', unit(sheet.studentSchool)],
      ['Department', (sheet.department && sheet.department.name || '').toUpperCase()],
      ['Title of Course', (sheet.course && sheet.course.title || '').toUpperCase()],
      ['School Offering Course', unit(sheet.offeringSchool)],
      ['Semester', sheet.semesterLabel],
      ['Session', sheet.session],
      [
        'Course Code',
        (sheet.course && sheet.course.code) +
          (sheet.course && sheet.course.unitLoad !== null
            ? '   ·   Units: ' + sheet.course.unitLoad
            : ''),
      ],
      ['Date', formatDate(sheet.generatedAt)],
    ].forEach(function (pair) {
      var row = el('div');
      row.appendChild(el('dt', null, pair[0] + ':'));
      row.appendChild(el('dd', null, pair[1] || '—'));
      meta.appendChild(row);
    });
    section.appendChild(meta);

    if (sheet.partial) {
      var partial = el(
        'p',
        'note',
        'This copy covers only some of the class, not the whole list.'
      );
      partial.style.margin = '0 1.25rem 1rem';
      section.appendChild(partial);
    }

    var scroller = el('div', 'table-scroll');
    var table = el('table');

    var thead = el('thead');
    var headRow = el('tr');
    COLUMNS.forEach(function (column) {
      headRow.appendChild(el('th', column[2], column[0]));
    });
    thead.appendChild(headRow);
    table.appendChild(thead);

    var tbody = el('tbody');
    (sheet.entries || []).forEach(function (entry) {
      var row = el('tr', entry.voided ? 'voided' : null);
      COLUMNS.forEach(function (column) {
        row.appendChild(el('td', column[2], column[1](entry)));
      });
      tbody.appendChild(row);
    });
    table.appendChild(tbody);
    scroller.appendChild(table);
    section.appendChild(scroller);

    section.appendChild(renderFooter(sheet));
    return section;
  }

  function renderFooter(sheet) {
    var grid = el('div', 'footer-grid');
    var summary = sheet.summary || {};

    var analysis = el('div');
    analysis.appendChild(el('h3', null, 'Analysis'));

    var grades = el('ul');
    Object.keys(summary.distribution || {}).forEach(function (grade) {
      grades.appendChild(el('li', null, grade + ' = ' + summary.distribution[grade]));
    });
    analysis.appendChild(grades);

    var stats = el('ul', 'tally');
    [
      ['Total', summary.total],
      ['Passed', summary.totalPass],
      ['Failed', summary.totalFail],
      ['Average', summary.averageTotal + '%'],
      ['Pass rate', summary.percentagePass + '%'],
      ['Fail rate', summary.percentageFail + '%'],
    ].forEach(function (pair) {
      stats.appendChild(el('li', null, pair[0] + ': ' + pair[1]));
    });
    analysis.appendChild(stats);
    grid.appendChild(analysis);

    var approvals = el('div');
    approvals.appendChild(el('h3', null, 'Approvals'));
    if (!sheet.approvals || sheet.approvals.length === 0) {
      approvals.appendChild(el('p', null, 'None recorded.'));
    } else {
      sheet.approvals.forEach(function (approval) {
        var item = el('div', 'approval');
        item.appendChild(
          el(
            'strong',
            null,
            (approval.action === 'REJECTED' ? 'REJECTED' : 'APPROVED') +
              ' — ' +
              officeLabel(approval.role, sheet, approval)
          )
        );
        item.appendChild(el('span', null, formatDate(approval.date)));
        approvals.appendChild(item);
      });
    }
    grid.appendChild(approvals);

    return grid;
  }

  /**
   * One issued document, rendered as whichever kind it is.
   *
   * The two kinds answer different questions — a result sheet is one course
   * across a class, a transcript is one student across their whole record —
   * so they get different renderers rather than one that half-fits both.
   */
  function renderDocument(result) {
    if (result.kind === 'RECEIPT') return renderReceipt(result.document);
    if (result.kind === 'DVC_SHEET') return renderDvcSheet(result.document);
    return result.kind === 'TRANSCRIPT'
      ? renderTranscript(result.document)
      : renderSheet(result.document);
  }

  /**
   * A result sheet on its way to the DVC, or approved by them (2026-12-09):
   * Semester, Omitted, Degree or Corrected Result. The server sends the table
   * as plain text cells, so the page prints them as they are; the printed
   * copy splits it into pages of twenty, and every row is here in order.
   */
  function renderDvcSheet(sheet) {
    var section = el('section', 'sheet');

    var head = el('div', 'sheet__head');
    head.appendChild(el('h2', null, (sheet.institution || '').toUpperCase()));
    head.appendChild(el('p', null, sheet.title + (sheet.pageCode ? '  ·  ' + sheet.pageCode : '')));
    section.appendChild(head);

    var meta = el('dl', 'meta');
    [
      ['Faculty', sheet.faculty],
      ['Department', sheet.department],
      ['Year', sheet.year],
      ['Semester', sheet.semester],
      ['Session', sheet.session],
      ['Students', sheet.studentCount],
      ['Stage', sheet.stageText],
    ].forEach(function (pair) {
      if (pair[1] === '' || pair[1] === null || pair[1] === undefined) return;
      var row = el('div');
      row.appendChild(el('dt', null, pair[0] + ':'));
      row.appendChild(el('dd', null, pair[1]));
      meta.appendChild(row);
    });
    section.appendChild(meta);

    var table = sheet.table || { columns: [], rows: [] };
    var scroller = el('div', 'table-scroll');
    // One line a cell: a class sheet has many course columns, and a name
    // broken over two lines ("HANNAH / K.") is harder to check than a scroll.
    var grid = el('table', 'dvc-table');
    var thead = el('thead');
    var headRow = el('tr');
    table.columns.forEach(function (column, index) {
      headRow.appendChild(el('th', index === 2 ? 'name' : null, column));
    });
    thead.appendChild(headRow);
    grid.appendChild(thead);
    var tbody = el('tbody');
    table.rows.forEach(function (cells) {
      var row = el('tr');
      cells.forEach(function (cell, index) {
        row.appendChild(el('td', index === 2 ? 'name' : null, cell));
      });
      tbody.appendChild(row);
    });
    grid.appendChild(tbody);
    scroller.appendChild(grid);
    section.appendChild(scroller);

    var footer = el('div', 'footer-grid');
    var notes = el('div');
    notes.appendChild(el('h3', null, 'Notes'));
    if (!sheet.notes || sheet.notes.length === 0) {
      notes.appendChild(el('p', null, 'None.'));
    } else {
      sheet.notes.forEach(function (note) {
        notes.appendChild(el('p', null, note));
      });
    }
    footer.appendChild(notes);

    var signed = el('div');
    signed.appendChild(el('h3', null, 'Signed'));
    (sheet.signOff || []).forEach(function (line) {
      var item = el('div', 'approval');
      item.appendChild(el('strong', null, line.office + (line.name ? ' — ' + line.name : '')));
      item.appendChild(el('span', null, line.signedAt ? formatDate(line.signedAt) : 'Not yet signed'));
      signed.appendChild(item);
    });
    footer.appendChild(signed);
    section.appendChild(footer);
    return section;
  }

  /** ₦12,500.00 from whole kobo — the receipt prints naira to the kobo. */
  function naira(kobo) {
    var value = Number(kobo || 0) / 100;
    return '₦' + value.toLocaleString('en-NG', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  /** "21/10/2026, 7:54 AM" — the receipt states the time a payment landed. */
  function formatDateTime(iso) {
    if (!iso) return '—';
    var date = new Date(iso);
    if (isNaN(date.getTime())) return '—';
    var hours = date.getHours();
    var minutes = String(date.getMinutes()).padStart(2, '0');
    var hour12 = hours % 12 === 0 ? 12 : hours % 12;
    return formatDate(iso) + ', ' + hour12 + ':' + minutes + (hours < 12 ? ' AM' : ' PM');
  }

  /**
   * A payment receipt (2026-11-11), in the order the PDF prints it: the
   * amount first — it is the figure a receipt is checked for — then the
   * details, then where the payment left the student. Never the student's
   * email: this page is public.
   */
  function renderReceipt(receipt) {
    var section = el('section', 'sheet');
    var payer = receipt.payer || {};
    var item = receipt.item || {};
    var department = receipt.department || {};

    var head = el('div', 'sheet__head');
    head.appendChild(el('h2', null, (receipt.institution || '').toUpperCase()));
    head.appendChild(el('p', null, 'PAYMENT RECEIPT'));
    section.appendChild(head);

    var amount = el('div', 'amount');
    amount.appendChild(el('p', 'amount__label', 'Amount paid'));
    amount.appendChild(el('p', 'amount__value', naira(receipt.amountKobo)));
    if (receipt.processingFeeKobo > 0) {
      amount.appendChild(
        el(
          'p',
          'amount__note',
          '+ ' + naira(receipt.processingFeeKobo) + ' Paystack charge · ' +
            naira(receipt.totalChargedKobo) + ' charged'
        )
      );
    }
    section.appendChild(amount);

    var meta = el('dl', 'meta');
    [
      ['Reference', receipt.reference],
      ['Paid by', payer.name],
      ['Reg. No.', payer.registrationNumber],
      ['Paid for', item.name],
      ['Session', item.session],
      ['Department', department.name],
      ['Paid on', formatDateTime(receipt.paidAt)],
      ['Payment method', receipt.paymentMethod
        ? receipt.paymentMethod.charAt(0).toUpperCase() +
          receipt.paymentMethod.slice(1).toLowerCase()
        : ''],
    ].forEach(function (pair) {
      if (!pair[1]) return;
      var row = el('div');
      row.appendChild(el('dt', null, pair[0] + ':'));
      row.appendChild(el('dd', null, pair[1]));
      meta.appendChild(row);
    });
    section.appendChild(meta);

    var grid = el('div', 'footer-grid');
    if (receipt.standing) {
      var standing = el('div');
      standing.appendChild(
        el(
          'h3',
          null,
          receipt.standing.settled ? 'Settled in full' : 'Standing after this payment'
        )
      );
      var stats = el('ul', 'tally');
      [
        ['Total for the session', naira(receipt.standing.totalKobo)],
        ['Paid to date', naira(receipt.standing.paidKobo)],
        ['Outstanding', naira(receipt.standing.outstandingKobo)],
        ['Payment', receipt.standing.paymentNumber + ' of up to ' +
          receipt.standing.instalmentsAllowed],
      ].forEach(function (pair) {
        stats.appendChild(el('li', null, pair[0] + ': ' + pair[1]));
      });
      standing.appendChild(stats);
      grid.appendChild(standing);
    }

    var about = el('div');
    about.appendChild(el('h3', null, 'About this document'));
    var list = el('ul');
    // The same statement the PDF's footer carries.
    list.appendChild(
      el(
        'li',
        null,
        'Collected through ' +
          issuerName() +
          ' on behalf of ' +
          (department.name || 'the department') +
          '. Confirms a payment received by ' +
          issuerName() +
          ' — not a receipt of the Bursary.'
      )
    );
    about.appendChild(list);
    grid.appendChild(about);

    section.appendChild(grid);
    return section;
  }

  /** Blank, not 0, when a row carries no grade points — 0 is what an F earns. */
  function points(value) {
    return value === null || value === undefined ? '' : String(value);
  }

  /**
   * The student academic record.
   *
   * Laid out in the same order as the printed page — header block, then the
   * grades session by session, then the totals — because the reader is
   * holding the paper and comparing it line by line. A tidier arrangement
   * that did not match the document would make the only task this page exists
   * for harder.
   */
  function renderTranscript(transcript) {
    var section = el('section', 'sheet');
    var student = transcript.student || {};

    var head = el('div', 'sheet__head');
    head.appendChild(el('h2', null, (transcript.institution || '').toUpperCase()));
    head.appendChild(el('p', null, "STUDENT'S ACADEMIC RECORD"));
    section.appendChild(head);

    // Only the fields the document actually carries. A row of em-dashes for
    // things the school never recorded would look like missing data rather
    // than data that was never collected.
    var meta = el('dl', 'meta');
    [
      ['Name of Student', (student.fullName || '').toUpperCase()],
      ['Reg. No.', student.registrationNumber],
      ['Sex', student.sex],
      ['Date of Birth', student.dateOfBirth ? formatDate(student.dateOfBirth) : ''],
      // Upper-cased to match the printed page exactly — this screen exists to
      // be read side by side with the paper, and a casing difference is one
      // more thing for the reader to have to dismiss.
      ['Nationality', (student.nationality || '').toUpperCase()],
      ['State of Origin', (student.stateOfOrigin || '').toUpperCase()],
      ['Date of Entry', student.dateOfEntry],
      ['Mode of Entry', (student.modeOfEntry || '').toUpperCase()],
      ['School', (student.school || '').toUpperCase()],
      ['Department', (student.department || '').toUpperCase()],
      ['Option', (student.programmeOption || '').toUpperCase()],
    ].forEach(function (pair) {
      if (!pair[1]) return;
      var row = el('div');
      row.appendChild(el('dt', null, pair[0] + ':'));
      row.appendChild(el('dd', null, pair[1]));
      meta.appendChild(row);
    });
    section.appendChild(meta);

    var scroller = el('div', 'table-scroll');
    var table = el('table');

    var thead = el('thead');
    var headRow = el('tr');
    ['Course Code', 'Title of Course', 'Units', 'Grade', 'Total Grade Points']
      .forEach(function (label, index) {
        headRow.appendChild(el('th', index >= 2 ? 'num' : '', label));
      });
    thead.appendChild(headRow);
    table.appendChild(thead);

    var tbody = el('tbody');
    (transcript.sessions || []).forEach(function (session) {
      if (session.broughtForward) {
        tbody.appendChild(
          totalRow('Brought forward', session.broughtForward, false)
        );
      }

      (session.semesters || []).forEach(function (semester) {
        var heading = el('tr');
        var cell = el('th', 'name', semester.heading);
        cell.colSpan = 5;
        heading.appendChild(cell);
        tbody.appendChild(heading);

        (semester.courses || []).forEach(function (course) {
          // A held row is dimmed the same way a voided sheet row is, so the
          // two documents signal "this does not count" identically.
          var row = el('tr', course.counted ? null : 'voided');
          row.appendChild(el('td', '', course.code));
          row.appendChild(
            el(
              'td',
              'name',
              course.title +
                (course.moderated ? ' †' : '') +
                (course.counted ? '' : ' ‡')
            )
          );
          row.appendChild(el('td', 'num', points(course.units)));
          row.appendChild(el('td', 'num', course.grade || ''));
          row.appendChild(el('td', 'num', points(course.gradePoints)));
          tbody.appendChild(row);
        });
      });

      if ((transcript.sessions || []).length > 1) {
        tbody.appendChild(
          totalRow('TOTAL AS AT ' + session.session, session.cumulative, true)
        );
      }
    });

    tbody.appendChild(totalRow('TOTAL', transcript.cumulative, true));
    table.appendChild(tbody);
    scroller.appendChild(table);
    section.appendChild(scroller);

    section.appendChild(renderTranscriptFooter(transcript));
    return section;
  }

  /** A units / grade-points line, with the CGPA when it is a running total. */
  function totalRow(label, totals, withGpa) {
    var row = el('tr');
    row.appendChild(el('td', '', ''));
    row.appendChild(el('td', 'name', label));
    row.appendChild(el('td', 'num', String(totals.units)));
    row.appendChild(el('td', 'num', withGpa ? 'CGPA ' + totals.gpa.toFixed(2) : ''));
    row.appendChild(el('td', 'num', String(totals.gradePoints)));
    return row;
  }

  function renderTranscriptFooter(transcript) {
    var grid = el('div', 'footer-grid');

    var totals = el('div');
    totals.appendChild(el('h3', null, 'Totals'));
    var stats = el('ul', 'tally');
    [
      ['Units', String(transcript.cumulative.units)],
      ['Grade points', String(transcript.cumulative.gradePoints)],
      ['CGPA', transcript.cumulative.gpa.toFixed(2)],
    ].forEach(function (pair) {
      stats.appendChild(el('li', null, pair[0] + ': ' + pair[1]));
    });
    totals.appendChild(stats);
    grid.appendChild(totals);

    var about = el('div');
    about.appendChild(el('h3', null, 'About this document'));
    var list = el('ul');
    if (transcript.courseAdvisor) {
      list.appendChild(el('li', null, 'Course Advisor: ' + transcript.courseAdvisor));
    }
    list.appendChild(el('li', null, 'Compiled ' + formatDate(transcript.generatedAt)));
    // The same statement the PDF carries. A verifier who reached this page
    // from a QR has not necessarily read the document's own small print.
    list.appendChild(
      el(
        'li',
        null,
        "Not the Registrar's official transcript — compiled from results " +
          'published through the departmental approval chain.'
      )
    );
    about.appendChild(list);
    grid.appendChild(about);

    (transcript.notices || []).forEach(function (notice) {
      grid.appendChild(el('p', 'note', notice));
    });

    return grid;
  }

  function renderError(message) {
    var box = el('div', 'verdict');
    box.appendChild(el('h2', null, 'Could not check this serial'));
    // Never "not genuine": a network failure says nothing about the document,
    // and implying otherwise would be worse than saying nothing at all.
    box.appendChild(el('p', null, message));
    return box;
  }

  // ── The check itself ────────────────────────────────────────────────────

  function show(node) {
    output.textContent = '';
    output.appendChild(node);
  }

  function verify(serial) {
    var trimmed = (serial || '').trim();
    if (!trimmed) return;

    submit.disabled = true;
    submit.textContent = 'Checking…';
    show(el('p', null, 'Checking this serial…'));

    fetch(API + '/verify/' + encodeURIComponent(trimmed))
      .then(function (response) {
        if (response.status === 429) {
          throw new Error(
            'Too many checks from this connection. Wait a minute and try again.'
          );
        }
        if (!response.ok) {
          throw new Error('The verification service could not be reached. Try again shortly.');
        }
        return response.json();
      })
      .then(function (body) {
        var result = body && body.data;
        if (!result) throw new Error('The verification service gave an unexpected answer.');
        // A document names its issuer; "no such serial" names nobody.
        applyIssuer(result.issuer || null);

        var fragment = document.createDocumentFragment();
        fragment.appendChild(renderVerdict(result));
        if (result.document) fragment.appendChild(renderDocument(result));
        show(fragment);
      })
      .catch(function (error) {
        // Only the messages thrown above are written for people. A network
        // failure is a TypeError ("Failed to fetch") and a malformed body a
        // SyntaxError — browser wording that must never reach the page.
        var raw = error instanceof TypeError || error instanceof SyntaxError;
        show(
          renderError(
            error && error.message && !raw
              ? error.message
              : 'No connection to the verification service. Check your network and try again.'
          )
        );
        applyIssuer(null);
      })
      .finally(function () {
        submit.disabled = false;
        submit.textContent = 'Verify';
      });
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    verify(input.value);
  });

  // Scanning a QR lands straight on the answer. Asking someone who has just
  // scanned a code to then press a button would be pointless friction.
  var fromUrl = serialFromUrl();
  if (fromUrl) {
    // Whose document it is shows once the answer names its issuer.
    brandLine.hidden = true;
    input.value = fromUrl;
    verify(fromUrl);
  }
})();
