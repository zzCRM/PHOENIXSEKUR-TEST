import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import PageHeader from '@/components/shared/PageHeader';
import { useCompany } from '@/lib/useCompany';
import { stockLevel } from '../../../shared/stock.js';
import { toast } from 'sonner';

const LEVEL = { ok: 'En stock', bas: 'Stock bas', rupture: 'Rupture' };

export default function Stocks() {
  const { companyId } = useCompany();
  const qc = useQueryClient();
  const [article, setArticle] = useState({ name: '', sku: '', quantity: 0, min_quantity: 0, unit: 'pièce' });
  const [move, setMove] = useState({ article_id: '', type: 'entree', quantity: 1, site_id: '', date: new Date().toISOString().slice(0, 10) });

  const { data: articles = [] } = useQuery({
    queryKey: ['articles_stock', companyId],
    queryFn: () => base44.entities.ArticleStock.filter({ company_id: companyId }),
    enabled: !!companyId,
  });
  const { data: mouvements = [] } = useQuery({
    queryKey: ['mouvements_stock', companyId],
    queryFn: () => base44.entities.MouvementStock.filter({ company_id: companyId }, '-date', 200),
    enabled: !!companyId,
  });
  const { data: sites = [] } = useQuery({
    queryKey: ['sites', companyId],
    queryFn: () => base44.entities.Site.filter({ company_id: companyId }),
    enabled: !!companyId,
  });

  const createArticle = useMutation({
    mutationFn: () => base44.entities.ArticleStock.create({ ...article, quantity: Number(article.quantity) || 0, min_quantity: Number(article.min_quantity) || 0, company_id: companyId }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['articles_stock'] }); setArticle({ name: '', sku: '', quantity: 0, min_quantity: 0, unit: 'pièce' }); toast.success('Article ajouté'); },
    onError: (error) => toast.error(error.message),
  });
  const createMove = useMutation({
    mutationFn: () => {
      const chosen = articles.find((item) => item.id === move.article_id);
      const site = sites.find((item) => item.id === move.site_id);
      return base44.entities.MouvementStock.create({
        ...move,
        quantity: Number(move.quantity) || 0,
        article_name: chosen?.name || '',
        site_name: site?.name || '',
        company_id: companyId,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['articles_stock'] });
      qc.invalidateQueries({ queryKey: ['mouvements_stock'] });
      toast.success('Mouvement enregistré');
    },
    onError: (error) => toast.error(error.message),
  });

  const alerts = useMemo(() => articles.filter((item) => stockLevel(item) !== 'ok'), [articles]);

  return (
    <div className="space-y-6">
      <PageHeader title="Stocks" subtitle="Matériel, seuils et affectations aux sites." />
      {alerts.length > 0 && (
        <Card className="p-3 text-sm">{alerts.length} article{alerts.length > 1 ? 's' : ''} sous le seuil ou en rupture.</Card>
      )}
      <Card className="p-4 grid grid-cols-1 md:grid-cols-5 gap-3">
        <div><Label>Article</Label><Input value={article.name} onChange={(e) => setArticle({ ...article, name: e.target.value })} /></div>
        <div><Label>Référence</Label><Input value={article.sku} onChange={(e) => setArticle({ ...article, sku: e.target.value })} /></div>
        <div><Label>Quantité</Label><Input type="number" value={article.quantity} onChange={(e) => setArticle({ ...article, quantity: e.target.value })} /></div>
        <div><Label>Seuil</Label><Input type="number" value={article.min_quantity} onChange={(e) => setArticle({ ...article, min_quantity: e.target.value })} /></div>
        <div className="flex items-end"><Button onClick={() => createArticle.mutate()} disabled={!article.name}>Ajouter</Button></div>
      </Card>
      <div className="space-y-2">
        {articles.map((item) => (
          <Card key={item.id} className="p-3 flex items-center justify-between">
            <div>
              <p className="font-medium">{item.name}</p>
              <p className="text-xs text-muted-foreground">{item.sku || 'Sans référence'} · {item.quantity || 0} {item.unit || ''}</p>
            </div>
            <span className="text-xs">{LEVEL[stockLevel(item)]}</span>
          </Card>
        ))}
        {articles.length === 0 && <p className="text-sm text-muted-foreground">Aucun article.</p>}
      </div>
      <Card className="p-4 grid grid-cols-1 md:grid-cols-5 gap-3">
        <div>
          <Label>Article</Label>
          <Select value={move.article_id} onValueChange={(article_id) => setMove({ ...move, article_id })}>
            <SelectTrigger><SelectValue placeholder="Choisir" /></SelectTrigger>
            <SelectContent>{articles.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label>Mouvement</Label>
          <Select value={move.type} onValueChange={(type) => setMove({ ...move, type })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="entree">Entrée</SelectItem>
              <SelectItem value="sortie">Sortie</SelectItem>
              <SelectItem value="affectation">Affectation site</SelectItem>
              <SelectItem value="retour">Retour</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div><Label>Quantité</Label><Input type="number" value={move.quantity} onChange={(e) => setMove({ ...move, quantity: e.target.value })} /></div>
        <div>
          <Label>Site</Label>
          <Select value={move.site_id || 'none'} onValueChange={(site_id) => setMove({ ...move, site_id: site_id === 'none' ? '' : site_id })}>
            <SelectTrigger><SelectValue placeholder="Aucun" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Aucun</SelectItem>
              {sites.map((site) => <SelectItem key={site.id} value={site.id}>{site.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="flex items-end"><Button onClick={() => createMove.mutate()} disabled={!move.article_id}>Enregistrer</Button></div>
      </Card>
      <div className="space-y-2">
        {mouvements.map((item) => (
          <p key={item.id} className="text-sm text-muted-foreground">{item.date} · {item.type} · {item.article_name} · {item.quantity}{item.site_name ? ` · ${item.site_name}` : ''}</p>
        ))}
      </div>
    </div>
  );
}
