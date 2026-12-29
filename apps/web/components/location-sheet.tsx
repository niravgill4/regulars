'use client';
import { useLocationForm } from './location-form';
import { Sheet, SheetBody, SheetFooter } from './sheet';
import { useRegulars } from './store-provider';
import { useToast } from './toast';
import { Button } from './ui';

export function LocationSheet({ locationId, suggestedName, onSaved, onClose }: { locationId?: string; suggestedName?: string; onSaved?: (id: string) => void; onClose: () => void }) {
  const location = useRegulars().locations.find((l) => l.id === locationId);
  const toast = useToast();
  const form = useLocationForm({ location, suggestedName, onSaved: (id) => { toast({ text: 'Location saved.' }); onSaved?.(id); onClose(); } });
  return (
    <Sheet title={location ? 'Edit location' : 'Add a location'} dirty={form.touched} onClose={onClose}>
      <SheetBody>{form.fields}</SheetBody>
      <SheetFooter><Button wide onClick={form.save}>Save location</Button></SheetFooter>
    </Sheet>
  );
}
