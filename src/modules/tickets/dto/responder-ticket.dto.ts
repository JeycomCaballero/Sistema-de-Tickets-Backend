import {
  IsArray,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class ImagenAdjuntaDto {
  @IsString()
  url: string;

  @IsString()
  @MaxLength(200)
  nombre: string;

  @IsString()
  @MaxLength(100)
  tipo: string;

  @IsNumber()
  tamano: number;
}

export class ResponderTicketDto {
  @IsString()
  @MinLength(1, { message: 'El mensaje no puede estar vacio' })
  @MaxLength(4000)
  mensaje: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ImagenAdjuntaDto)
  imagenes?: ImagenAdjuntaDto[];
}

