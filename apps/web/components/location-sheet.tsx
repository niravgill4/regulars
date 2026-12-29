'use client';
import { useLocationForm } from './location-form';
import { Sheet, SheetBody, SheetFooter } from './sheet';
import { useRegulars } from './store-provider';
import { useToast } from './toast';
import { Button } from './ui';

export function LocationSheet({ locationId, onClose }: { locationId?: string; onClose: () => void }) {
  const location = useRegulars().locations.find((l) => l.id === locationId);
  const toast = useToast();
  const form = useLocationForm({ location, onSaved: () => { toast({ text: 'Location saved.' }); onClose(); } });
  return (
    <Sheet title={location ? 'Edit location' : 'Add a location'} dirty={form.touched} onClose={onClose}>
      <SheetBody>{form.fields}</SheetBody>
      <SheetFooter><Button wide onClick={form.save}>Save location</Button></SheetFooter>
    </Sheet>
  );
}
