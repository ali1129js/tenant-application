import { z } from "zod";
import { toValidationResult, type ValidationResult } from "./errors";
import { citySchema, houseNumberSchema, postalCodeSchema, streetSchema } from "./fields";

export const ADDRESS_FIELDS = ["street", "houseNumber", "postalCode", "city"] as const;
export type AddressField = (typeof ADDRESS_FIELDS)[number];

/** The home address of the applicant, part of step 1 since APF-14. */
export const addressSchema = z.object({
  street: streetSchema,
  houseNumber: houseNumberSchema,
  postalCode: postalCodeSchema,
  city: citySchema,
});

/** What the visitor has typed so far for the address. May be empty or invalid. */
export type AddressDraft = Record<AddressField, string>;

export type Address = z.infer<typeof addressSchema>;

/** The four address fields a suggestion can fill. Missing parts stay as they were typed. */
export type AddressParts = Partial<Record<AddressField, string>>;

export function validateAddress(draft: AddressDraft): ValidationResult<AddressField, Address> {
  return toValidationResult(addressSchema.safeParse(draft), ADDRESS_FIELDS);
}

export const EMPTY_ADDRESS: AddressDraft = {
  street: "",
  houseNumber: "",
  postalCode: "",
  city: "",
};
