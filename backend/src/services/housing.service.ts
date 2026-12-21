import { AppError } from '../utils/errors.js';
import { randomUUID } from 'node:crypto';
import { pokemonRepository } from '../repositories/pokemon.repository.js';
import {
  HOUSE_STYLES,
  HouseRow,
  HouseStyle,
  HOUSE_CHEST_CAPACITIES,
  MAX_HOUSE_PRICE,
  housingRepository,
} from '../repositories/housing.repository.js';

const HOUSE_LOCATIONS: Record<string, { title: string; price: number }> = {
  littleroot: { title: 'Littleroot Town', price: 30000 },
  oldale: { title: 'Oldale Town', price: 30000 },
  petalburg: { title: 'Petalburg City', price: 30000 },
  rustboro: { title: 'Rustboro City', price: 30000 },
  slateport: { title: 'Slateport City', price: 30000 },
  mauville: { title: 'Mauville City', price: 30000 },
  verdanturf: { title: 'Verdanturf Town', price: 30000 },
  fallarbor: { title: 'Fallarbor Town', price: 30000 },
  lavaridge: { title: 'Lavaridge Town', price: 30000 },
  dewford: { title: 'Dewford Town', price: 30000 },
  everGrande: { title: 'Ever Grande City', price: 30000 },
  pacifidlog: { title: 'Pacifidlog Town', price: 30000 },
  fortree: { title: 'Fortree City', price: 30000 },
  lilycove: { title: 'Lilycove City', price: 30000 },
  mossdeep: { title: 'Mossdeep City', price: 30000 },
};
const HOUSE_BUYBACK_PRICE = 20_000;

function readProperty(propertyId: string) {
  const [location, footprint] = propertyId.split(':');
  const metadata = HOUSE_LOCATIONS[location];
  if (!metadata || !/^\d{1,3}-\d{1,3}$/.test(footprint ?? '')) {
    throw new AppError('Esta casa não está disponível para negociação.', 400);
  }
  return { propertyId, location, title: `Casa de ${metadata.title}`, price: metadata.price };
}

function toPublic(row: HouseRow) {
  return {
    propertyId: row.property_id,
    ownerTrainerId: row.owner_trainer_id,
    ownerName: row.owner_name || 'Treinador',
    title: row.title,
    location: row.location,
    purchasePrice: row.purchase_price,
    interiorStyle: row.interior_style,
    listingPrice: row.listing_price,
  };
}

function toPublicListing(row: Awaited<ReturnType<typeof housingRepository.listOpenListings>>[number]) {
  return {
    id: row.id,
    propertyId: row.property_id,
    sellerTrainerId: row.seller_trainer_id,
    sellerName: row.seller_name || 'Treinador',
    title: row.title,
    location: row.location,
    interiorStyle: row.interior_style,
    price: row.price,
    createdAt: row.created_at,
  };
}

const HOUSE_FURNITURE: Array<{ key: string; name: string; price: number; description: string; future?: boolean }> = [
  { key: 'small-chest', name: 'Baú pequeno', price: 180, description: `Armazena até ${HOUSE_CHEST_CAPACITIES['small-chest']} itens.` },
  { key: 'large-chest', name: 'Baú reforçado', price: 320, description: `Armazena até ${HOUSE_CHEST_CAPACITIES['large-chest']} itens.` },
  { key: 'single-bed-green', name: 'Cama verde', price: 420, description: 'Cama de solteiro para descansar.' },
  { key: 'single-bed-blue', name: 'Cama azul', price: 420, description: 'Cama de solteiro em azul.' },
  { key: 'rug-red', name: 'Tapete vermelho', price: 150, description: 'Tapete retangular para a sala.' },
  { key: 'desk', name: 'Mesa de madeira', price: 280, description: 'Uma mesa para decorar o interior.' },
  { key: 'wardrobe', name: 'Guarda-roupa', price: 560, description: 'Guarde roupas e acessórios.' },
  { key: 'bookcase', name: 'Estante de livros', price: 380, description: 'Uma estante cheia de histórias.' },
  { key: 'chair', name: 'Cadeira', price: 110, description: 'Assento de madeira para sua sala.' },
  { key: 'fireplace', name: 'Lareira', price: 780, description: 'Uma lareira para aquecer o ambiente.' },
  { key: 'painting', name: 'Quadro de paisagem', price: 220, description: 'Um quadro decorativo para sua casa.' },
  { key: 'plant', name: 'Planta ornamental', price: 120, description: 'Um toque verde para sua casa.' },
  { key: 'poke-pc', name: 'PC Pokémon', price: 900, description: 'Acesse o armazenamento de Pokémon dentro de casa.' },
  { key: 'breeding-machine', name: 'Máquina de breeding', price: 12000, description: 'Cruze dois Pokémon compatíveis, herde IVs e receba o filhote após 1 minuto de teste.' },
  { key: 'healing-machine', name: 'Máquina de cura', price: 5000, description: 'Cure gratuitamente seu time dentro de casa. Uma por casa.' },
];

export class HousingService {
  async status(trainerId: number, propertyId: string) {
    const property = readProperty(propertyId);
    const house = await housingRepository.findStatus(propertyId);
    if (!house) return { available: true, ...property };
    return {
      available: false,
      ...toPublic(house),
      ownedByYou: house.owner_trainer_id === trainerId,
      hasAccess: await housingRepository.canVisit(propertyId, trainerId),
    };
  }

  catalog() { return { items: HOUSE_FURNITURE }; }

  async rename(trainerId: number, propertyId: string, title: string) {
    readProperty(propertyId);
    const cleanTitle = title.trim();
    if (cleanTitle.length < 2 || cleanTitle.length > 32) throw new AppError('O nome da casa deve ter de 2 a 32 caracteres.', 400);
    try { await housingRepository.rename(propertyId, trainerId, cleanTitle); return { title: cleanTitle, message: 'Nome da casa atualizado.' }; }
    catch (error) { throw new AppError(error instanceof Error ? error.message : 'Não foi possível renomear a casa.', 409); }
  }

  async furniture(trainerId: number, propertyId: string) {
    try { return { furniture: await housingRepository.getFurniture(propertyId, trainerId) }; }
    catch (error) { throw new AppError(error instanceof Error ? error.message : 'Não foi possível consultar os móveis.', 403); }
  }

  async healAtHome(trainerId: number, propertyId: string, furnitureId: string) {
    readProperty(propertyId);
    try {
      await housingRepository.assertPlacedHealingMachine(propertyId, furnitureId, trainerId);
      const result = await pokemonRepository.healTrainerTeam(trainerId, 0);
      return { message: 'Sua equipe foi curada gratuitamente pela máquina de cura.', ...result };
    } catch (error) {
      throw new AppError(error instanceof Error ? error.message : 'Não foi possível curar a equipe nesta casa.', 409);
    }
  }

  async breedingStatus(trainerId: number, propertyId: string, furnitureId: string) {
    try {
      const session = await housingRepository.getBreedingStatus(propertyId, furnitureId, trainerId);
      if (!session) return { active: false, progress: 0, spriteIndex: 0, ready: false, remainingMs: 0, parentIds: null, offspringSpeciesId: null, startedAtMs: null, completesAtMs: null };
      const startedAt = Number(session.started_at_ms);
      const completesAt = Number(session.completes_at_ms);
      const now = Date.now();
      const progress = Math.max(0, Math.min(100, Math.floor(((now - startedAt) / 60_000) * 100)));
      const spriteIndex = progress >= 100 ? 4 : progress >= 80 ? 3 : progress >= 50 ? 2 : 1;
      return {
        active: true,
        progress,
        spriteIndex,
        ready: progress >= 100,
        remainingMs: Math.max(0, completesAt - now),
        parentIds: [session.parent1_id, session.parent2_id],
        offspringSpeciesId: session.child_species_id,
        startedAtMs: startedAt,
        completesAtMs: completesAt,
      };
    } catch (error) {
      throw new AppError(error instanceof Error ? error.message : 'Não foi possível consultar a máquina de breeding.', 403);
    }
  }

  async startBreeding(trainerId: number, propertyId: string, furnitureId: string, parent1Id: number, parent2Id: number) {
    readProperty(propertyId);
    try {
      await housingRepository.startBreeding(propertyId, furnitureId, trainerId, parent1Id, parent2Id);
      return { message: 'O ovo começou a se formar. O teste leva 1 minuto.', ...await this.breedingStatus(trainerId, propertyId, furnitureId) };
    } catch (error) {
      throw new AppError(error instanceof Error ? error.message : 'Não foi possível iniciar o cruzamento.', 409);
    }
  }

  async collectBreeding(trainerId: number, propertyId: string, furnitureId: string) {
    readProperty(propertyId);
    try {
      const result = await housingRepository.collectBreeding(propertyId, furnitureId, trainerId);
      return { ...result, message: `${result.pokemon.species.name} saiu do ovo${result.stored ? ' e foi enviado para o armazenamento' : ' e entrou no seu time'}.` };
    } catch (error) {
      throw new AppError(error instanceof Error ? error.message : 'Não foi possível retirar o ovo.', 409);
    }
  }

  async chestContents(trainerId: number, propertyId: string, furnitureId: string) {
    try { return await housingRepository.chestContents(propertyId, furnitureId, trainerId); }
    catch (error) { throw new AppError(error instanceof Error ? error.message : 'Não foi possível abrir o baú.', 403); }
  }

  async depositChestItem(trainerId: number, propertyId: string, furnitureId: string, inventoryItemId: number, quantity: number) {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) throw new AppError('Escolha uma quantidade válida.', 400);
    try { return await housingRepository.depositChestItem(propertyId, furnitureId, trainerId, inventoryItemId, quantity); }
    catch (error) { throw new AppError(error instanceof Error ? error.message : 'Não foi possível guardar o item.', 400); }
  }

  async withdrawChestItem(trainerId: number, propertyId: string, furnitureId: string, chestItemId: number, quantity: number) {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) throw new AppError('Escolha uma quantidade válida.', 400);
    try { return await housingRepository.withdrawChestItem(propertyId, furnitureId, trainerId, chestItemId, quantity); }
    catch (error) { throw new AppError(error instanceof Error ? error.message : 'Não foi possível retirar o item.', 400); }
  }

  async buyFurniture(trainerId: number, propertyId: string, itemKey: string) {
    readProperty(propertyId);
    const item = HOUSE_FURNITURE.find((entry) => entry.key === itemKey);
    if (!item || item.future) throw new AppError('Este item ainda não está disponível para compra.', 400);
    try {
      await housingRepository.buyFurniture({ id: randomUUID(), propertyId, trainerId, itemKey, price: item.price });
      return { message: `${item.name} comprado. Coloque-o no interior da casa.`, moneySpent: item.price };
    } catch (error) { throw new AppError(error instanceof Error ? error.message : 'Não foi possível comprar o móvel.', 409); }
  }

  async placeFurniture(trainerId: number, propertyId: string, id: string, x: number, y: number) {
    readProperty(propertyId);
    if (!Number.isInteger(x) || x < 1 || x > 10 || !Number.isInteger(y) || y < 1 || y > 8 || (x === 6 && y >= 7)) throw new AppError('Escolha uma posição válida no cômodo, sem bloquear a porta nem a passagem.', 400);
    try { await housingRepository.placeFurniture({ id, propertyId, trainerId, x, y }); return { message: 'Móvel posicionado.' }; }
    catch (error) { throw new AppError(error instanceof Error ? error.message : 'Não foi possível posicionar o móvel.', 409); }
  }

  async visitors(trainerId: number, propertyId: string) {
    try { return { visitors: await housingRepository.visitors(propertyId, trainerId) }; }
    catch (error) { throw new AppError(error instanceof Error ? error.message : 'Não foi possível carregar os visitantes.', 403); }
  }

  async addVisitor(trainerId: number, propertyId: string, guestId: number) {
    try { await housingRepository.addVisitor(propertyId, trainerId, guestId); return { message: 'Treinador autorizado a visitar a casa.' }; }
    catch (error) { throw new AppError(error instanceof Error ? error.message : 'Não foi possível liberar o acesso.', 400); }
  }

  async removeVisitor(trainerId: number, propertyId: string, guestId: number) {
    try { await housingRepository.removeVisitor(propertyId, trainerId, guestId); return { message: 'Acesso removido.' }; }
    catch (error) { throw new AppError(error instanceof Error ? error.message : 'Não foi possível remover o acesso.', 403); }
  }

  async owned(trainerId: number) {
    return { houses: (await housingRepository.listOwned(trainerId)).map(toPublic) };
  }

  async buy(trainerId: number, propertyId: string) {
    const property = readProperty(propertyId);
    try {
      const house = await housingRepository.buyAvailable({
        trainerId,
        propertyId,
        title: property.title,
        location: property.location,
        price: property.price,
      });
      if (!house) throw new Error('Não foi possível carregar sua casa.');
      return { house: toPublic(house), message: `Casa comprada por ₽ ${new Intl.NumberFormat('pt-BR').format(property.price)}.` };
    } catch (error) {
      throw new AppError(error instanceof Error ? error.message : 'Não foi possível comprar esta casa.', 409);
    }
  }

  async sell(trainerId: number, propertyId: string) {
    readProperty(propertyId);
    try {
      const { money, chestItemsReturned } = await housingRepository.sellOwned(propertyId, trainerId, HOUSE_BUYBACK_PRICE);
      return {
        money,
        message: `Casa vendida por ₽ ${new Intl.NumberFormat('pt-BR').format(HOUSE_BUYBACK_PRICE)}.${chestItemsReturned ? ` ${chestItemsReturned} item(ns) dos baús voltaram à mochila.` : ''}`,
      };
    } catch (error) {
      throw new AppError(error instanceof Error ? error.message : 'Não foi possível vender esta casa.', 409);
    }
  }

  async customize(trainerId: number, propertyId: string, style: HouseStyle) {
    readProperty(propertyId);
    if (!HOUSE_STYLES.includes(style)) throw new AppError('Estilo de interior inválido.', 400);
    try {
      await housingRepository.updateInterior(propertyId, trainerId, style);
      return { interiorStyle: style, message: 'O interior da casa foi atualizado.' };
    } catch (error) {
      throw new AppError(error instanceof Error ? error.message : 'Não foi possível personalizar a casa.', 409);
    }
  }

  async list(trainerId: number) {
    const listings = await housingRepository.listOpenListings(trainerId);
    return { listings: listings.map(toPublicListing) };
  }

  async mine(trainerId: number) {
    const listings = await housingRepository.listMine(trainerId);
    return { listings: listings.map(toPublicListing) };
  }

  async createListing(trainerId: number, propertyId: string, price: number) {
    readProperty(propertyId);
    if (!Number.isSafeInteger(price) || price < 1 || price > MAX_HOUSE_PRICE) {
      throw new AppError('O preço deve ficar entre ₽ 1 e ₽ 2.000.000.000.', 400);
    }
    try {
      const id = await housingRepository.createListing(propertyId, trainerId, price);
      return { id, message: 'Casa anunciada no Pookpe.' };
    } catch (error) {
      throw new AppError(error instanceof Error ? error.message : 'Não foi possível anunciar esta casa.', 409);
    }
  }

  async buyListing(listingId: number, trainerId: number) {
    try {
      const result = await housingRepository.buyListing(listingId, trainerId);
      return { ...result, message: 'Compra concluída. A casa agora é sua.' };
    } catch (error) {
      throw new AppError(error instanceof Error ? error.message : 'Não foi possível comprar esta casa.', 409);
    }
  }

  async cancelListing(listingId: number, trainerId: number) {
    try {
      await housingRepository.cancelListing(listingId, trainerId);
      return { message: 'Anúncio da casa retirado.' };
    } catch (error) {
      throw new AppError(error instanceof Error ? error.message : 'Não foi possível retirar o anúncio.', 409);
    }
  }
}

export const housingService = new HousingService();
