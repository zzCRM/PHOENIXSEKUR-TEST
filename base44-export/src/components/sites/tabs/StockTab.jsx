import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useCompany } from '@/lib/useCompany';

export default function StockTab({ siteId }) {
  const { companyId } = useCompany();
  const { data: mouvements = [] } = useQuery({
    queryKey: ['mouvements_stock', companyId],
    queryFn: () => base44.entities.MouvementStock.filter({ company_id: companyId }, '-date', 200),
    enabled: !!companyId && !!siteId,
  });
  const rows = mouvements.filter((item) => item.site_id === siteId);
  if (!siteId) return <p className="text-sm text-muted-foreground">Enregistrez le site pour voir le matériel affecté.</p>;
  if (!rows.length) return <p className="text-sm text-muted-foreground">Aucun matériel affecté à ce site. Les affectations se saisissent dans Stocks.</p>;
  return (
    <div className="space-y-2">
      {rows.map((item) => (
        <p key={item.id} className="text-sm">{item.date} · {item.article_name} · {item.quantity} · {item.type}</p>
      ))}
    </div>
  );
}
