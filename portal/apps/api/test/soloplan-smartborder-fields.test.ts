import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSoloplanFilePayload,
  buildSoloplanUpdatePayload,
  resolveCustomsFileApiFields,
  type PortalShipmentForSoloplan,
} from '../src/integrations/soloplan-order.mapper';

function baseShipment(
  overrides: Partial<PortalShipmentForSoloplan> = {},
): PortalShipmentForSoloplan {
  return {
    id: 'test',
    trackingNumber: 'VLBTEST',
    reference: 'VLBTEST',
    goodsDescription: 'Test',
    packageCount: 1,
    weightKg: 10,
    pickupCompany: 'A',
    pickupStreet: 'S 1',
    pickupZip: '6800',
    pickupCity: 'Feldkirch',
    pickupCountry: 'AT',
    deliveryCompany: 'B',
    deliveryStreet: 'S 2',
    deliveryZip: '9000',
    deliveryCity: 'St. Gallen',
    deliveryCountry: 'CH',
    customer: { customerNumber: '1', name: 'Kunde' },
    positions: [{ description: 'Test', quantity: 1 }],
    ...overrides,
  };
}

describe('Soloplan FileAPI SmartBorder-Felder', () => {
  it('mapped telefon_Smartborder, mailSmartborder, sMSSmartBorder', () => {
    const fields = resolveCustomsFileApiFields(
      baseShipment({
        telefonSmartborder: '+436769075070',
        mailSmartborder: 'disposition@beispiel.at',
        smsSmartBorder: true,
      }),
    );

    assert.equal(fields.telefonSmartborder, '+436769075070');
    assert.equal(fields.mailSmartborder, 'disposition@beispiel.at');
    assert.equal(fields.smsSmartBorder, true);
  });

  it('akzeptiert Schema-Keys und Legacy-Title-Keys aus extras', () => {
    const fields = resolveCustomsFileApiFields(
      baseShipment({
        extras: {
          telefon_Smartborder: '+436641234567',
          mailSmartborder: 'Info@Beispiel.AT',
          sMSSmartBorder: 'true',
        },
      }),
    );

    assert.equal(fields.telefonSmartborder, '+436641234567');
    assert.equal(fields.mailSmartborder, 'info@beispiel.at');
    assert.equal(fields.smsSmartBorder, true);
  });

  it('setzt actionAttribute create nur auf Order (keine Sendungs-Create)', () => {
    const payload = buildSoloplanFilePayload(baseShipment(), { format: 'order' }) as {
      order: Array<{
        actionAttribute?: string;
        consignments: Array<{
          actionAttribute?: string;
          consignmentItems?: Array<{ actionAttribute?: string }>;
        }>;
      }>;
      consignment?: unknown;
    };
    assert.equal(payload.consignment, undefined);
    const order = payload.order[0];
    assert.equal(order.actionAttribute, 'create');
    assert.equal(order.consignments[0].actionAttribute, undefined);
    const items = order.consignments[0].consignmentItems || [];
    assert.ok(items.length > 0);
    assert.equal(items[0].actionAttribute, undefined);
  });

  it('schreibt Schema-Property-Keys in OrderImportPortalVLB-v4 Create-JSON', () => {
    const payload = buildSoloplanFilePayload(
      baseShipment({
        verzollungsauftrag: true,
        kennzeichen: 'W-12345T',
        telefonSmartborder: '+436769075070',
        mailSmartborder: 'disposition@beispiel.at',
        smsSmartBorder: true,
        documents: [
          {
            fileName: 'abl.pdf',
            category: 'ABL',
            contentBase64: 'QQ==',
          },
        ],
      }),
      { format: 'order' },
    ) as {
      order: Array<{
        verzollungsauftrag?: boolean;
        exportVLBPORTAL?: boolean;
        documentData?: unknown[];
        consignments: Array<Record<string, unknown>>;
      }>;
    };

    const order = payload.order[0];
    const c = order.consignments[0];
    assert.equal(order.verzollungsauftrag, true);
    assert.equal(order.exportVLBPORTAL, true);
    assert.equal(c.telefon_Smartborder, '+436769075070');
    assert.equal(c.mailSmartborder, 'disposition@beispiel.at');
    assert.equal(c.sMSSmartBorder, true);
    // Kennzeichen/Grenze nicht im v4-Schema → nicht mitsenden
    assert.equal(c.kennzeichen, undefined);
    assert.equal(c['kennzeichenAnhänger'], undefined);
    assert.equal(c['grenzübergang'], undefined);
    assert.equal(c.zeitpunktanderGrenze, undefined);
    // Verzollung-Create: Docs bewusst weggelassen (folgen als Order-Update)
    assert.equal(order.documentData, undefined);
    assert.equal(c.documentData, undefined);
    // Verzollungsauftrag nur als named Flag (kein order.customFields – Schema verbietet es)
    assert.equal(
      (c.customFields as { customBool8?: boolean } | undefined)?.customBool8,
      undefined,
    );
    assert.equal(
      (order as { customFields?: { customBool8?: boolean } }).customFields,
      undefined,
    );
    // Title-Schreibweise darf nicht im JSON landen (CarLo additionalProperties:false)
    assert.equal(c.Telefon_Smartborder, undefined);
    assert.equal(c.MailSmartborder, undefined);
    assert.equal(c.SMSSmartBorder, undefined);
  });

  it('Normal-Create: documentData nur am Order, nicht an Consignment', () => {
    const payload = buildSoloplanFilePayload(
      baseShipment({
        documents: [
          { fileName: 'abl.pdf', category: 'ABL', contentBase64: 'QQ==' },
        ],
      }),
      { format: 'order' },
    ) as {
      order: Array<{
        documentData?: Array<{ category?: string }>;
        consignments: Array<Record<string, unknown>>;
      }>;
    };
    const order = payload.order[0];
    assert.equal(order.documentData?.[0]?.category, 'ABL');
    assert.equal(order.consignments[0].documentData, undefined);
  });

  it('setzt verzollungsauftrag bei extras.verzollung (ohne order.customFields)', () => {
    const payload = buildSoloplanFilePayload(
      baseShipment({ extras: { verzollung: true } }),
      { format: 'order' },
    ) as {
      order: Array<{
        verzollungsauftrag?: boolean;
        customFields?: { customBool8?: boolean; customBool10?: boolean };
        consignments: Array<Record<string, unknown>>;
      }>;
    };
    assert.equal(payload.order[0].verzollungsauftrag, true);
    assert.equal(payload.order[0].customFields, undefined);
    const cf = payload.order[0].consignments[0].customFields as {
      customBool8?: boolean;
      customBool10?: boolean;
    };
    assert.equal(cf.customBool8, undefined);
    assert.equal(cf.customBool10, true);
  });

  it('setzt order.customFields nie (OrderImport Schema)', () => {
    const payload = buildSoloplanFilePayload(baseShipment(), { format: 'order' }) as {
      order: Array<{ customFields?: { customBool8?: boolean } }>;
    };
    assert.equal(payload.order[0].customFields, undefined);
  });

  it('Docs-Update: documentData nur am Order (PortalVLB-v4)', () => {
    const payload = buildSoloplanUpdatePayload(
      baseShipment({
        soloplanRef: '454144',
        documents: [
          { fileName: 'abl.pdf', category: 'ABL', contentBase64: 'QQ==' },
        ],
      }),
      { format: 'order' },
    ) as {
      order: Array<{
        number?: number;
        documentData?: Array<{ category?: string }>;
        consignments: Array<Record<string, unknown>>;
      }>;
    };
    const order = payload.order[0];
    assert.equal(order.number, 454144);
    assert.equal(order.documentData?.[0]?.category, 'ABL');
    assert.equal(order.consignments[0].documentData, undefined);
    assert.equal(order.consignments[0].itemNumber, 1);
  });

  it('teilt Absender-name1 bei >40 Zeichen (CarLo-Limit)', () => {
    const long =
      'Dobler Werbetextilien Gesellschaft m.b.H.'; // 41 Zeichen
    assert.ok(long.length > 40);
    const payload = buildSoloplanFilePayload(
      baseShipment({
        verzollungsauftrag: true,
        pickupCompany: long,
      }),
      { format: 'order' },
    ) as {
      order: Array<{ consignments: Array<Record<string, unknown>> }>;
    };
    const sender = payload.order[0].consignments[0].sender as {
      name1?: string;
      name2?: string;
    };
    assert.ok((sender.name1 || '').length <= 35);
    assert.ok((sender.name2 || '').length <= 35);
    assert.equal(
      [sender.name1, sender.name2].filter(Boolean).join(' '),
      long,
    );
  });

  it('Verzollung: Soloplan-Kunde bleibt Auftraggeber trotz abweichendem Frachtzahler', () => {
    const payload = buildSoloplanFilePayload(
      baseShipment({
        verzollungsauftrag: true,
        customer: {
          customerNumber: '845',
          name: 'Herzog Transportmanagement e.U.',
          matchcode: '845',
        },
        order: {
          externalNumber: 'VLB220900009',
          freightPayer: {
            customerNumber: '845',
            name: 'Heron CNC',
          },
        },
      }),
      { format: 'order' },
    ) as {
      order: Array<{ customer?: { number?: string | number; name1?: string } }>;
    };
    const customer = payload.order[0].customer || {};
    assert.equal(String(customer.number), '845');
    assert.equal(customer.name1, 'Herzog Transportmanagement e.U.');
  });
});
