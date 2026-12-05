import React, { useEffect, useState } from "react";

import { composeEventHandlers } from "@excalidraw/common";

import { useTunnels } from "../../context/tunnels";
import { useUIAppState } from "../../context/ui-appState";
import { t } from "../../i18n";
import {
  useApp,
  useAppProps,
  useEditorInterface,
  useExcalidrawContainer,
  useExcalidrawSetAppState,
} from "../App.context";
import { UserList } from "../UserList";
import DropdownMenu from "../dropdownMenu/DropdownMenu";
import DropdownMenuSub from "../dropdownMenu/DropdownMenuSub";
import { withInternalFallback } from "../hoc/withInternalFallback";
import { HamburgerMenuIcon } from "../icons";

import * as DefaultItems from "./DefaultItems";
import { readStylePanelPinned } from "./stylePanelPreference";

const STORAGE_KEY = "yashmind-main-menu";

const readMenuPreference = () => {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "closed";
  } catch {
    return true;
  }
};

const MainMenu = Object.assign(
  withInternalFallback(
    "MainMenu",
    ({
      children,
      onSelect,
      stayOpen = false,
      pinStylePanel = false,
    }: {
      children?: React.ReactNode;
      /**
       * Called when any menu item is selected (clicked on).
       */
      onSelect?: (event: Event) => void;
      /** keep the menu on screen until its button is clicked again */
      stayOpen?: boolean;
      /** keep the style panel on screen unless auto-hide was chosen */
      pinStylePanel?: boolean;
    }) => {
      const { MainMenuTunnel } = useTunnels();
      const editorInterface = useEditorInterface();
      const appState = useUIAppState();
      const appProps = useAppProps();
      const setAppState = useExcalidrawSetAppState();
      const { container } = useExcalidrawContainer();
      const [keepOpen, setKeepOpen] = useState(readMenuPreference);
      const app = useApp();
      useEffect(() => {
        if (pinStylePanel) {
          app.setStylesPanelPinned(readStylePanelPinned());
        }
      }, [app]);
      // on phones the menu fills the screen, so it keeps opening on demand
      const pinned = stayOpen && editorInterface.formFactor !== "phone";
      const open = pinned ? keepOpen : appState.openMenu === "canvas";

      // an always-open menu must not hold on to the keyboard
      const releaseFocus = () => {
        if (document.activeElement?.closest(".main-menu")) {
          container?.focus();
        }
      };
      useEffect(() => {
        if (pinned && open) {
          const frame = requestAnimationFrame(releaseFocus);
          return () => cancelAnimationFrame(frame);
        }
      });

      const toggle = () => {
        if (!pinned) {
          setAppState({
            openMenu: open ? null : "canvas",
            openPopup: null,
            openDialog: null,
          });
          return;
        }
        setKeepOpen(!keepOpen);
        try {
          localStorage.setItem(STORAGE_KEY, keepOpen ? "closed" : "open");
        } catch {
          // private browsing: the choice just isn't remembered
        }
      };

      return (
        <MainMenuTunnel.In>
          <DropdownMenu open={open}>
            <DropdownMenu.Trigger
              onToggle={toggle}
              data-testid="main-menu-trigger"
              className="main-menu-trigger"
            >
              {HamburgerMenuIcon}
            </DropdownMenu.Trigger>
            <DropdownMenu.Content
              pinned={pinned}
              onClickOutside={() =>
                pinned ? releaseFocus() : setAppState({ openMenu: null })
              }
              onSelect={composeEventHandlers(onSelect, () => {
                setAppState({ openMenu: null });
              })}
              className="main-menu"
              align="start"
            >
              {children}
              {editorInterface.formFactor === "phone" &&
                appState.collaborators.size > 0 && (
                  <fieldset className="UserList-Wrapper">
                    <legend>{t("labels.collaborators")}</legend>
                    <UserList
                      mobile={true}
                      collaborators={appState.collaborators}
                      userToFollow={appProps.userToFollow?.socketId || null}
                      currentUserControls={appProps.currentUserControls}
                    />
                  </fieldset>
                )}
            </DropdownMenu.Content>
          </DropdownMenu>
        </MainMenuTunnel.In>
      );
    },
  ),
  {
    Trigger: DropdownMenu.Trigger,
    Item: DropdownMenu.Item,
    ItemLink: DropdownMenu.ItemLink,
    ItemCustom: DropdownMenu.ItemCustom,
    Group: DropdownMenu.Group,
    Separator: DropdownMenu.Separator,
    Sub: DropdownMenuSub,
    DefaultItems,
  },
);

export default MainMenu;
