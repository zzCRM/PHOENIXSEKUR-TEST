import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Card } from '@/components/ui/card';
import DateIntervalPicker from '@/components/shared/DateIntervalPicker';
import PageHeader from '@/components/shared/PageHeader';
import { useCompany } from '@/lib/useCompany';
import { computeMarge } from '../../../shared/marge.js';

const euro = (value) => `${(Number(value) || 0).toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €`;

export default function Marge() {
  const { companyId } = useCompany();
  const [dateRange, setDateRange] = useState({ start: '', end: '' });
  const { data: sites = [] } = useQuery({ queryKey: ['sites', companyId], queryFn: () => base44.entities.Site.filter({ company_id: companyId }), enabled: !!companyId });
  const { data: clients = [] } = useQuery({ queryKey: ['clients', companyId], queryFn: () => base44.entities.Client.filter({ company_id: companyId }), enabled: !!companyId });
  const { data: agents = [] } = useQuery({ queryKey: ['agents', companyId], queryFn: () => base44.entities.Agent.filter({ company_id: companyId }), enabled: !!companyId });
  const { data: prises = [] } = useQuery({ queryKey: ['prises_service', companyId], queryFn: () => base44.entities.PriseDeService.filter({ company_id: companyId }, '-date', 5000), enabled: !!companyId });
  const { data: invoices = [] } = useQuery({ queryKey: ['invoices', companyId], queryFn: () => base44.entities.Invoice.filter({ company_id: companyId }, '-date', 1000), enabled: !!companyId });

  const result = useMemo(
    () => computeMarge({ sites, clients, agents, prises, invoices, start: dateRange.start, end: dateRange.end }),
    [sites, clients, agents, prises, invoices, dateRange],
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Marge" subtitle="Coût des heures pointées, tarif client par site, et montant facturé par client." />
      <DateIntervalPicker dateRange={dateRange} onDateRangeChange={setDateRange} />
      <Card className="p-4 overflow-x-auto">
        <h2 className="font-semibold mb-3">Par site</h2>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-muted-foreground"><th className="p-2">Site</th><th className="p-2">Client</th><th className="p-2 text-right">Heures</th><th className="p-2 text-right">Vente</th><th className="p-2 text-right">Coût</th><th className="p-2 text-right">Marge</th></tr></thead>
          <tbody>
            {result.bySite.map((row) => (
              <tr key={row.site_id} className="border-t">
                <td className="p-2">{row.site_name}</td>
                <td className="p-2">{row.client_name}</td>
                <td className="p-2 text-right">{row.hours.toFixed(1)}</td>
                <td className="p-2 text-right">{euro(row.revenue)}</td>
                <td className="p-2 text-right">{euro(row.cost)}</td>
                <td className="p-2 text-right">{euro(row.marge)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card className="p-4 overflow-x-auto">
        <h2 className="font-semibold mb-3">Par client</h2>
        <table className="w-full text-sm">
          <thead><tr className="text-left text-muted-foreground"><th className="p-2">Client</th><th className="p-2 text-right">Heures</th><th className="p-2 text-right">Facturé HT</th><th className="p-2 text-right">Coût</th><th className="p-2 text-right">Marge</th></tr></thead>
          <tbody>
            {result.byClient.map((row) => (
              <tr key={row.client_id} className="border-t">
                <td className="p-2">{row.client_name}</td>
                <td className="p-2 text-right">{row.hours.toFixed(1)}</td>
                <td className="p-2 text-right">{euro(row.billed)}</td>
                <td className="p-2 text-right">{euro(row.cost)}</td>
                <td className="p-2 text-right">{euro(row.marge)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
